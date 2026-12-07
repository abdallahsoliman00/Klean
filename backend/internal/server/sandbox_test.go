package server_test

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"mime/multipart"
	"net"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"klean/backend/internal/config"
	"klean/backend/internal/server"
	"klean/backend/internal/tools"
)

func dialWS(t *testing.T, e *toolEnv, path string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	conn, _, err := websocket.Dial(ctx, "ws"+strings.TrimPrefix(e.api.URL, "http")+path, nil)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { conn.CloseNow() })
	return conn
}

func TestRunCommandWithoutWindow(t *testing.T) {
	e := setupTools(t)
	end := as[part](t, find(e.say("/run ls", nil), "tool_end").data["part"])
	if end.Status != "error" || !strings.Contains(end.Error, "No Klean window is open") {
		t.Fatalf("no window: %+v", end)
	}
}

// fakeWindow answers the sandbox's messages like a window whose machine has
// an in-memory file system. Klean's own commands (setting up the workspace,
// listing outputs, reading and writing files, rendering) are recognised;
// anything else goes to command, which may change the files.
type fakeWindow struct {
	mu      sync.Mutex
	files   map[string][]byte // by absolute path
	runs    []map[string]any
	command func(cmd string, files map[string][]byte) (stdout string, exitCode int)
}

func startWindow(t *testing.T, e *toolEnv, command func(string, map[string][]byte) (string, int)) *fakeWindow {
	t.Helper()
	conn := dialWS(t, e, config.SandboxPath)
	ctx := context.Background()
	var hello map[string]any
	if err := wsjson.Read(ctx, conn, &hello); err != nil || hello["idleMs"] != float64(config.SandboxIdleTimeout.Milliseconds()) {
		t.Fatalf("hello: %v %v", hello, err)
	}
	w := &fakeWindow{files: map[string][]byte{}, command: command}
	go func() {
		for {
			var m map[string]any
			if wsjson.Read(ctx, conn, &m) != nil {
				return
			}
			if m["type"] == "run" {
				_ = wsjson.Write(ctx, conn, w.answer(m))
			}
		}
	}()
	return w
}

// lastQuoted is the last '...' word of a command.
func lastQuoted(cmd string) string {
	end := strings.LastIndex(cmd, "'")
	return cmd[strings.LastIndex(cmd[:end], "'")+1 : end]
}

func (w *fakeWindow) answer(m map[string]any) map[string]any {
	w.mu.Lock()
	defer w.mu.Unlock()
	w.runs = append(w.runs, m)
	cmd := m["command"].(string)
	res := map[string]any{"type": "result", "id": m["id"], "exitCode": 0}
	under := func(dir string) []string {
		var out []string
		for p := range w.files {
			if strings.HasPrefix(p, dir+"/") {
				out = append(out, strings.TrimPrefix(p, dir+"/"))
			}
		}
		sort.Strings(out)
		return out
	}
	switch {
	case strings.Contains(cmd, "sha256sum"):
		dir := cmd[strings.LastIndex(cmd, "cd '")+4:]
		dir = dir[:strings.Index(dir, "'")]
		var hashes, sizes strings.Builder
		for _, p := range under(dir) {
			data := w.files[dir+"/"+p]
			fmt.Fprintf(&hashes, "%x  ./%s\n", sha256.Sum256(data), p)
			fmt.Fprintf(&sizes, "%d ./%s\n", len(data), p)
		}
		res["stdout"] = hashes.String() + "--\n" + sizes.String()
	case strings.HasPrefix(cmd, "cat '"):
		res["stdout"] = base64.StdEncoding.EncodeToString(w.files[lastQuoted(cmd)])
	case strings.Contains(cmd, "&& cat > '"):
		w.files[lastQuoted(cmd)], _ = base64.StdEncoding.DecodeString(m["input"].(string))
	case strings.HasPrefix(cmd, "python3 - "):
		res["stdout"] = `{"total":3,"first":1,"last":1,"pages":["cGFnZQ=="]}`
	default:
		out, code := w.command(cmd, w.files)
		res["stdout"], res["stderr"], res["exitCode"] = out, "warn", code
	}
	return res
}

// run is the message that ran the command, if any.
func (w *fakeWindow) run(command string) map[string]any {
	w.mu.Lock()
	defer w.mu.Unlock()
	for _, m := range w.runs {
		if m["command"] == command {
			return m
		}
	}
	return nil
}

func TestRunCommandInWindow(t *testing.T) {
	e := setupTools(t)
	w := startWindow(t, e, func(cmd string, files map[string][]byte) (string, int) {
		files[config.OutputsDir+"/report.zip"] = []byte("PK " + cmd)
		if cmd == "echo hi" {
			files[config.OutputsDir+"/notes.md"] = []byte("# Notes")
		}
		return "hi\n", 3
	})

	ev := e.say("/run echo hi", nil)
	run := w.run("echo hi")
	if run == nil || run["chatId"] != e.chatID || run["cwd"] != config.WorkspaceDir ||
		run["timeoutMs"] != float64(config.DefaultCommandTimeout*1000) {
		t.Fatalf("run message: %v", run)
	}
	end := as[part](t, find(ev, "tool_end").data["part"])
	saved := end.Result["artifacts"].([]any)
	if end.Status != "done" || end.Result["stdout"] != "hi\n" || end.Result["exitCode"] != float64(3) ||
		end.Result["timedOut"] != false || len(saved) != 2 {
		t.Fatalf("part: %+v", end)
	}
	if n := strings.Count(names(ev), "artifact"); n != 2 || strings.Index(names(ev), "artifact") > strings.Index(names(ev), "tool_end") {
		t.Fatalf("artifact events: %s", names(ev))
	}
	last, _ := e.fake.Last()
	input := last["input"].([]any)
	out := input[len(input)-1].(map[string]any)["output"].(string)
	if !strings.HasPrefix(out, "Exit code: 3\n\nstdout:\nhi\n\n\nstderr:\nwarn") || !strings.Contains(out, "- report.zip (id ") {
		t.Fatalf("output sent to the model: %q", out)
	}

	arts := e.chat().Artifacts
	if len(arts) != 2 || arts[0].Title != "notes.md" || arts[0].Kind != "markdown" || arts[0].Content != "# Notes" ||
		arts[1].Title != "report.zip" || arts[1].Kind != "file" {
		t.Fatalf("artifacts: %+v", arts)
	}
	zip := arts[1].ID
	res, err := http.Get(e.api.URL + "/api/artifacts/" + zip + "/file?version=1")
	if err != nil {
		t.Fatal(err)
	}
	body, _ := io.ReadAll(res.Body)
	res.Body.Close()
	if string(body) != "PK echo hi" || !strings.Contains(res.Header.Get("Content-Disposition"), "report.zip") ||
		res.Header.Get("Cache-Control") != config.FileCacheControl {
		t.Fatalf("file: %q %v", body, res.Header)
	}
	if code := e.do("GET", "/artifacts/"+zip+"/preview", nil, nil); code != http.StatusNotFound {
		t.Fatalf("a zip has no preview: %d", code)
	}

	// writing the same path again adds a version; unchanged files are left alone
	end = as[part](t, find(e.say("/run echo again", nil), "tool_end").data["part"])
	saved = end.Result["artifacts"].([]any)
	if len(saved) != 1 || saved[0].(map[string]any)["artifactId"] != zip || saved[0].(map[string]any)["version"] != float64(2) {
		t.Fatalf("second run: %+v", end.Result)
	}
}

func TestUploadsReachTheSandbox(t *testing.T) {
	e := setupTools(t)
	w := startWindow(t, e, func(string, map[string][]byte) (string, int) { return "", 0 })

	var form bytes.Buffer
	mw := multipart.NewWriter(&form)
	fw, _ := mw.CreateFormFile("file", "data.csv")
	_, _ = fw.Write([]byte("a,b\n1,2\n"))
	_ = mw.Close()
	res, err := http.Post(e.api.URL+"/api/uploads", mw.FormDataContentType(), &form)
	if err != nil {
		t.Fatal(err)
	}
	var ups []map[string]any
	_ = json.NewDecoder(res.Body).Decode(&ups)
	res.Body.Close()
	if res.StatusCode != http.StatusCreated || len(ups) != 1 || ups[0]["name"] != "data.csv" || ups[0]["size"] != float64(8) {
		t.Fatalf("upload: %d %v", res.StatusCode, ups)
	}
	id := ups[0]["id"].(string)

	e.say("/run ls", map[string]any{"uploadIds": []string{id}})
	if got := string(w.files[config.UploadsDir+"/data.csv"]); got != "a,b\n1,2\n" {
		t.Fatalf("upload in the sandbox: %q", got)
	}
	first := e.fake.Requests()[0]
	if raw, _ := json.Marshal(first["input"]); !strings.Contains(string(raw), "[Uploaded file: /workspace/uploads/data.csv]") {
		t.Fatalf("model input: %s", raw)
	}
	if code := e.do("POST", "/chats/"+e.chatID+"/messages",
		map[string]any{"providerId": e.providerID, "model": "fake-small", "uploadIds": []string{id}}, nil); code != http.StatusUnprocessableEntity {
		t.Fatalf("reusing an upload: %d", code)
	}

	// an upload whose bytes aren't what its name says is refused
	form.Reset()
	mw = multipart.NewWriter(&form)
	fw, _ = mw.CreateFormFile("file", "fake.docx")
	_, _ = fw.Write([]byte("not a zip"))
	_ = mw.Close()
	if res, _ := http.Post(e.api.URL+"/api/uploads", mw.FormDataContentType(), &form); res.StatusCode != http.StatusUnprocessableEntity {
		t.Fatalf("fake docx: %d", res.StatusCode)
	}
}

func TestImagesAndTextFilesReachTheSandbox(t *testing.T) {
	e := setupTools(t)
	w := startWindow(t, e, func(string, map[string][]byte) (string, int) { return "", 0 })

	e.say("/run ls", map[string]any{"images": []any{imageOf("image/png", pngBytes)},
		"files": []any{map[string]string{"name": "notes.txt", "text": "first"}}})
	e.say("/run ls", map[string]any{"images": []any{imageOf("image/jpeg", jpegBytes)},
		"files": []any{map[string]string{"name": "notes.txt", "text": "second"}}})
	for name, want := range map[string][]byte{
		"image-1.png": pngBytes, "image-2.jpg": jpegBytes, "notes.txt": []byte("first"), "notes (2).txt": []byte("second"),
	} {
		if got := w.files[config.UploadsDir+"/"+name]; !bytes.Equal(got, want) {
			t.Fatalf("%s in the sandbox: %q", name, got)
		}
	}
	requests := e.fake.Requests()
	raw, _ := json.Marshal(requests[len(requests)-1]["input"])
	for _, line := range []string{"[Uploaded file: /workspace/uploads/image-1.png]", "[Uploaded file: /workspace/uploads/notes (2).txt]"} {
		if !strings.Contains(string(raw), line) {
			t.Fatalf("model input lacks %q: %s", line, raw)
		}
	}
}

func TestViewFileAndCopyArtifact(t *testing.T) {
	e := setupTools(t)
	w := startWindow(t, e, func(string, map[string][]byte) (string, int) { return "", 0 })

	end := as[part](t, find(e.say("/view outputs/chart.png", nil), "tool_end").data["part"])
	if end.Status != "done" || end.Result["path"] != "outputs/chart.png" || end.Result["pages"] != float64(1) {
		t.Fatalf("view: %+v", end)
	}
	last, _ := e.fake.Last()
	raw, _ := json.Marshal(last["input"])
	if !strings.Contains(string(raw), "page 1 to 1 of 3") || !strings.Contains(string(raw), "data:image/png;base64,cGFnZQ==") {
		t.Fatalf("the model wasn't shown the page: %s", raw)
	}
	if end := as[part](t, find(e.say("/view notes.docx", nil), "tool_end").data["part"]); end.Status != "error" {
		t.Fatalf("a docx can't be viewed: %+v", end)
	}

	e.say("/loop", nil) // makes a markdown artifact, "Loop"
	a := e.chat().Artifacts[0]
	end = as[part](t, find(e.say("/copy "+a.ID, nil), "tool_end").data["part"])
	if end.Status != "done" || end.Result["path"] != config.ArtifactsDir+"/Loop.md" {
		t.Fatalf("copy: %+v", end)
	}
	if !strings.HasPrefix(string(w.files[config.ArtifactsDir+"/Loop.md"]), "Request with") {
		t.Fatalf("copied: %q", w.files[config.ArtifactsDir+"/Loop.md"])
	}
	if end := as[part](t, find(e.say("/copy nope", nil), "tool_end").data["part"]); end.Error != "There is no artifact nope in this chat." {
		t.Fatalf("missing: %+v", end)
	}
}

// wispPacket encodes one Wisp packet.
func wispPacket(typ byte, id uint32, payload []byte) []byte {
	return append(binary.LittleEndian.AppendUint32([]byte{typ}, id), payload...)
}

func wispConnect(conn *websocket.Conn, id uint32, address string) error {
	host, port, _ := net.SplitHostPort(address)
	p, _ := strconv.Atoi(port)
	req := binary.LittleEndian.AppendUint16([]byte{1}, uint16(p))
	return conn.Write(context.Background(), websocket.MessageBinary, wispPacket(1, id, append(req, host...)))
}

func readWisp(t *testing.T, conn *websocket.Conn) (byte, uint32, []byte) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_, m, err := conn.Read(ctx)
	if err != nil || len(m) < 5 {
		t.Fatalf("wisp read: %v %v", m, err)
	}
	return m[0], binary.LittleEndian.Uint32(m[1:5]), m[5:]
}

func echoServer(t *testing.T) string {
	t.Helper()
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				buf := make([]byte, 64)
				n, _ := c.Read(buf)
				_, _ = c.Write(buf[:n])
				c.Close()
			}()
		}
	}()
	return ln.Addr().String()
}

func TestWispProxy(t *testing.T) {
	web := tools.NewWeb()
	web.AllowPrivate = true
	e := setupTools(t, server.WithWeb(web))
	conn := dialWS(t, e, config.WispPath)
	if typ, id, p := readWisp(t, conn); typ != 3 || id != 0 || binary.LittleEndian.Uint32(p) != config.WispBufferPackets {
		t.Fatalf("handshake: %d %d %v", typ, id, p)
	}
	if err := wispConnect(conn, 7, echoServer(t)); err != nil {
		t.Fatal(err)
	}
	_ = conn.Write(context.Background(), websocket.MessageBinary, wispPacket(2, 7, []byte("ping")))
	if typ, id, p := readWisp(t, conn); typ != 2 || id != 7 || string(p) != "ping" {
		t.Fatalf("echo: %d %d %q", typ, id, p)
	}
	// The server hung up: the stream closes as voluntary.
	if typ, id, p := readWisp(t, conn); typ != 4 || id != 7 || p[0] != 2 {
		t.Fatalf("close: %d %d %v", typ, id, p)
	}
}

func TestWispRefusesLocalAddresses(t *testing.T) {
	e := setupTools(t) // the real web tools
	conn := dialWS(t, e, config.WispPath)
	readWisp(t, conn)
	if err := wispConnect(conn, 1, echoServer(t)); err != nil {
		t.Fatal(err)
	}
	if typ, id, p := readWisp(t, conn); typ != 4 || id != 1 || p[0] != 0x42 {
		t.Fatalf("local connect: %d %d %v", typ, id, p)
	}
}
