package server_test

import (
	"context"
	"encoding/binary"
	"net"
	"strconv"
	"strings"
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

func TestRunCommandInWindow(t *testing.T) {
	e := setupTools(t)
	conn := dialWS(t, e, config.SandboxPath)
	ctx := context.Background()
	var hello map[string]any
	if err := wsjson.Read(ctx, conn, &hello); err != nil || hello["idleMs"] != float64(config.SandboxIdleTimeout.Milliseconds()) {
		t.Fatalf("hello: %v %v", hello, err)
	}
	got := make(chan map[string]any, 1)
	go func() {
		var run map[string]any
		if wsjson.Read(ctx, conn, &run) != nil {
			return
		}
		got <- run
		_ = wsjson.Write(ctx, conn, map[string]any{"type": "result", "id": run["id"], "stdout": "hi\n", "stderr": "warn", "exitCode": 3})
	}()

	ev := e.say("/run echo hi", nil)
	run := <-got
	if run["type"] != "run" || run["chatId"] != e.chatID || run["command"] != "echo hi" ||
		run["timeoutMs"] != float64(config.DefaultCommandTimeout*1000) {
		t.Fatalf("run message: %v", run)
	}
	end := as[part](t, find(ev, "tool_end").data["part"])
	if end.Status != "done" || end.Result["stdout"] != "hi\n" || end.Result["exitCode"] != float64(3) {
		t.Fatalf("part: %+v", end)
	}
	last, _ := e.fake.Last()
	input := last["input"].([]any)
	if out := input[len(input)-1].(map[string]any)["output"]; out != "Exit code: 3\n\nstdout:\nhi\n\n\nstderr:\nwarn" {
		t.Fatalf("output sent to the model: %q", out)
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
