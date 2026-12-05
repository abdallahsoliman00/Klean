package server

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/coder/websocket"
	"github.com/coder/websocket/wsjson"

	"klean/backend/internal/config"
	"klean/backend/internal/tools"
)

// The machines run_command uses live in the UI (unkernel, in the browser), so
// a command goes to an open window over the sandbox WebSocket and its result
// comes back the same way. One window runs every chat's machine: each
// chat's disk can only be open in one place. Further windows wait their turn.
//
// Messages to the window: {"type":"hello","idleMs"}, then {"type":"run","id",
// "chatId","command","timeoutMs"} and {"type":"cancel","id"}. From it:
// {"type":"result","id","stdout","stderr","exitCode","signal","error"}.

// commandResult is how a command ended. Error is set when it could not run
// at all (the machine would not boot, the timeout passed); ExitCode is nil
// when a signal ended it.
type commandResult struct {
	ID       string `json:"id"`
	Stdout   string `json:"stdout"`
	Stderr   string `json:"stderr"`
	ExitCode *int   `json:"exitCode"`
	Signal   *int   `json:"signal"`
	Error    string `json:"error"`
}

type sandboxHost struct {
	conn    *websocket.Conn
	mu      sync.Mutex
	pending map[string]chan commandResult
}

type sandboxHub struct {
	mu     sync.Mutex
	hosts  []*sandboxHost // hosts[0] runs the commands
	nextID int
}

var errNoSandboxHost = errors.New("no window to run commands in")

// serveSandbox keeps an open window's WebSocket for as long as it is open.
func (s *Server) serveSandbox(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil) // nil: the page must come from this server
	if err != nil {
		return
	}
	conn.SetReadLimit(config.MaxSandboxMessage)
	h := &sandboxHost{conn: conn, pending: map[string]chan commandResult{}}
	hello := map[string]any{"type": "hello", "idleMs": config.SandboxIdleTimeout.Milliseconds()}
	if wsjson.Write(r.Context(), conn, hello) != nil {
		return
	}
	s.sandbox.add(h)
	defer s.sandbox.remove(h)
	for {
		var res commandResult
		if err := wsjson.Read(s.ctx, conn, &res); err != nil {
			conn.CloseNow()
			return
		}
		h.mu.Lock()
		ch := h.pending[res.ID]
		delete(h.pending, res.ID)
		h.mu.Unlock()
		if ch != nil {
			ch <- res // buffered: the caller may have stopped waiting
		}
	}
}

func (hub *sandboxHub) add(h *sandboxHost) {
	hub.mu.Lock()
	defer hub.mu.Unlock()
	hub.hosts = append(hub.hosts, h)
}

// remove forgets a window that went away; the commands it was running fail.
func (hub *sandboxHub) remove(h *sandboxHost) {
	hub.mu.Lock()
	for i, x := range hub.hosts {
		if x == h {
			hub.hosts = append(hub.hosts[:i], hub.hosts[i+1:]...)
			break
		}
	}
	hub.mu.Unlock()
	h.mu.Lock()
	defer h.mu.Unlock()
	for id, ch := range h.pending {
		ch <- commandResult{ID: id, Error: "The Klean window running the command was closed."}
		delete(h.pending, id)
	}
}

// run sends a command to the window and waits for its result.
func (hub *sandboxHub) run(ctx context.Context, chatID, command string, timeout time.Duration) (commandResult, error) {
	hub.mu.Lock()
	if len(hub.hosts) == 0 {
		hub.mu.Unlock()
		return commandResult{}, errNoSandboxHost
	}
	h := hub.hosts[0]
	hub.nextID++
	id := fmt.Sprint(hub.nextID)
	hub.mu.Unlock()

	ch := make(chan commandResult, 1)
	h.mu.Lock()
	h.pending[id] = ch
	h.mu.Unlock()
	defer func() {
		h.mu.Lock()
		delete(h.pending, id)
		h.mu.Unlock()
	}()
	msg := map[string]any{"type": "run", "id": id, "chatId": chatID, "command": command, "timeoutMs": timeout.Milliseconds()}
	if err := wsjson.Write(ctx, h.conn, msg); err != nil {
		return commandResult{}, errNoSandboxHost
	}
	wait := time.NewTimer(timeout + config.SandboxBootAllowance)
	defer wait.Stop()
	select {
	case res := <-ch:
		return res, nil
	case <-wait.C:
		_ = wsjson.Write(context.Background(), h.conn, map[string]any{"type": "cancel", "id": id})
		return commandResult{Error: "The window did not answer in time."}, nil
	case <-ctx.Done():
		// The reply was stopped: the window stops the command too.
		_ = wsjson.Write(context.Background(), h.conn, map[string]any{"type": "cancel", "id": id})
		return commandResult{}, ctx.Err()
	}
}

// runCommand runs a shell command in the chat's machine.
func (t *turn) runCommand(ctx context.Context, raw json.RawMessage) (outcome, error) {
	var args struct {
		Command string
		Timeout int
	}
	if err := parseArgs(raw, &args); err != nil {
		return outcome{}, err
	}
	if strings.TrimSpace(args.Command) == "" {
		return outcome{}, failTool("command is empty.")
	}
	secs := min(max(args.Timeout, 1), config.MaxCommandTimeout)
	if args.Timeout == 0 {
		secs = config.DefaultCommandTimeout
	}
	res, err := t.s.sandbox.run(ctx, t.chatID, args.Command, time.Duration(secs)*time.Second)
	switch {
	case errors.Is(err, errNoSandboxHost):
		return outcome{}, failTool("No Klean window is open, and commands run inside one. " +
			"Tell the user the command could not run until Klean is open.")
	case err != nil:
		return outcome{}, err
	case res.Error != "":
		return outcome{}, failTool("%s", res.Error)
	}
	stdout := tools.ClipMiddle(res.Stdout, config.MaxCommandOutputChars)
	stderr := tools.ClipMiddle(res.Stderr, config.MaxCommandOutputChars)
	return outcome{
		result: map[string]any{"exitCode": res.ExitCode, "signal": res.Signal, "stdout": stdout, "stderr": stderr},
		output: formatCommand(res.ExitCode, res.Signal, stdout, stderr),
	}, nil
}

// formatCommand is what the model reads of a finished command.
func formatCommand(exitCode, signal *int, stdout, stderr string) string {
	var b strings.Builder
	switch {
	case exitCode != nil:
		fmt.Fprintf(&b, "Exit code: %d", *exitCode)
	case signal != nil:
		fmt.Fprintf(&b, "Killed by signal %d", *signal)
	}
	for _, s := range []struct{ name, text string }{{"stdout", stdout}, {"stderr", stderr}} {
		if s.text != "" {
			fmt.Fprintf(&b, "\n\n%s:\n%s", s.name, s.text)
		}
	}
	return b.String()
}
