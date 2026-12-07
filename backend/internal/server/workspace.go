package server

import (
	"context"
	"crypto/sha256"
	_ "embed"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"path"
	"slices"
	"strings"
	"time"

	"klean/backend/internal/config"
	"klean/backend/internal/files"
	"klean/backend/internal/prompt"
	"klean/backend/internal/store"
	"klean/backend/internal/tools"
)

// The sandbox tools: run_command, view_file and copy_artifact. Each works
// in the chat's workspace (config.WorkspaceDir), which the first of them in
// a reply sets up, writing the user's uploads into it.

// sandboxFailure is a tool error for a sandbox that couldn't do what was asked.
func sandboxFailure(err error) error {
	if errors.Is(err, errNoSandboxHost) {
		return failTool("No Klean window is open, and commands run inside one. " +
			"Tell the user the command could not run until Klean is open.")
	}
	var tf *toolFailure
	if errors.As(err, &tf) || errors.Is(err, context.Canceled) {
		return err
	}
	return failTool("The sandbox couldn't run that: %v", err)
}

// exec runs a program in the chat's machine. The error is for a machine that
// couldn't run it; how the program itself ended is in the result.
func (t *turn) exec(ctx context.Context, req execRequest) (commandResult, error) {
	if req.Timeout == 0 {
		req.Timeout = config.SandboxHelperTimeout
	}
	res, err := t.s.sandbox.run(ctx, t.chatID, req)
	if err == nil && res.Error != "" {
		err = errors.New(res.Error)
	}
	if err != nil {
		return res, sandboxFailure(err)
	}
	return res, nil
}

// helper is exec for Klean's own commands, which must succeed.
func (t *turn) helper(ctx context.Context, req execRequest) (commandResult, error) {
	res, err := t.exec(ctx, req)
	if err != nil {
		return res, err
	}
	if res.ExitCode == nil || *res.ExitCode != 0 {
		msg := strings.TrimSpace(res.Stderr)
		if msg == "" {
			msg = "a command of Klean's failed"
		}
		return res, sandboxFailure(errors.New(msg))
	}
	return res, nil
}

// prepareWorkspace makes the workspace's folders and writes what the user
// attached to the chat into the uploads folder: each file the machine doesn't
// have yet (all of them, on a new disk), or has with other bytes (a name
// reused after an edit removed the message that first had it). It runs once
// per reply.
func (t *turn) prepareWorkspace(ctx context.Context) error {
	if t.workspaceReady {
		return nil
	}
	ws := files.Quote(config.WorkspaceDir)
	res, err := t.helper(ctx, execRequest{Command: fmt.Sprintf(
		`[ -w %[1]s ] || { sudo -n mkdir -p %[1]s && sudo -n chown "$(id -u):$(id -g)" %[1]s; } && cd %[1]s && `+
			"mkdir -p %[2]s %[3]s && %[4]s",
		ws, files.Quote(config.OutputsDir), files.Quote(config.ArtifactsDir), files.ListCommand(config.UploadsDir))})
	if err != nil {
		return err
	}
	present := files.ParseListing(res.Stdout)
	history, err := t.s.db.Messages(t.chatID)
	if err != nil {
		return err
	}
	imageData, err := t.s.db.ChatImageData(t.chatID)
	if err != nil {
		return err
	}
	for _, list := range sandboxFiles(history, imageData) {
		for _, f := range list {
			if err := t.writeUpload(ctx, f, present); err != nil {
				return err
			}
		}
	}
	t.workspaceReady = true
	return nil
}

// writeUpload writes an attached file into the uploads folder unless the
// machine has it already: a document by its size, as its bytes are large
// and only read when needed; anything else by its hash.
func (t *turn) writeUpload(ctx context.Context, f sandboxFile, present map[string]files.Entry) error {
	e, ok := present[f.name]
	if ok && e.Size == f.size && (f.data == nil || e.Hash == fmt.Sprintf("%x", sha256.Sum256(f.data))) {
		return nil
	}
	data := f.data
	if f.uploadID != "" {
		_, stored, err := t.s.db.GetUpload(f.uploadID)
		if err != nil {
			return err
		}
		data = stored
	}
	return t.writeFile(ctx, config.UploadsDir+"/"+f.name, data)
}

// writeFile puts data at the absolute path in the machine.
func (t *turn) writeFile(ctx context.Context, file string, data []byte) error {
	if data == nil {
		data = []byte{} // an empty file still gets an empty stdin
	}
	_, err := t.helper(ctx, execRequest{
		Command: fmt.Sprintf("mkdir -p %s && cat > %s", files.Quote(path.Dir(file)), files.Quote(file)),
		Input:   data,
	})
	return err
}

// readFile reads the file at the absolute path in the machine.
func (t *turn) readFile(ctx context.Context, file string) ([]byte, error) {
	res, err := t.helper(ctx, execRequest{Command: "cat " + files.Quote(file), Binary: true})
	if err != nil {
		return nil, err
	}
	data, err := base64.StdEncoding.DecodeString(res.Stdout)
	if err != nil {
		return nil, sandboxFailure(fmt.Errorf("%s came back unreadable", file))
	}
	return data, nil
}

// listOutputs lists the outputs folder by relative path.
func (t *turn) listOutputs(ctx context.Context) (map[string]files.Entry, error) {
	res, err := t.helper(ctx, execRequest{Command: files.ListCommand(config.OutputsDir)})
	if err != nil {
		return nil, err
	}
	return files.ParseListing(res.Stdout), nil
}

// ---------------- run_command ----------------

// savedArtifact is an artifact a command made or added a version to.
type savedArtifact struct {
	ArtifactID string `json:"artifactId"`
	Title      string `json:"title"`
	Version    int    `json:"version"`
}

// runCommand runs a shell command in the chat's workspace, then saves the
// files it wrote to the outputs folder as artifacts.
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
	if err := t.prepareWorkspace(ctx); err != nil {
		return outcome{}, err
	}
	before, err := t.listOutputs(ctx)
	if err != nil {
		return outcome{}, err
	}
	res, err := t.exec(ctx, execRequest{Command: args.Command, Timeout: time.Duration(secs) * time.Second, Cwd: config.WorkspaceDir})
	if err != nil {
		return outcome{}, err
	}
	after, err := t.listOutputs(ctx)
	if err != nil {
		return outcome{}, err
	}
	saved, notes, err := t.saveOutputs(ctx, after, files.Changed(before, after))
	if err != nil {
		return outcome{}, err
	}
	stdout := tools.ClipMiddle(res.Stdout, config.MaxCommandOutputChars)
	stderr := tools.ClipMiddle(res.Stderr, config.MaxCommandOutputChars)
	return outcome{
		result: map[string]any{"exitCode": res.ExitCode, "signal": res.Signal, "stdout": stdout, "stderr": stderr,
			"timedOut": res.TimedOut, "artifacts": saved},
		output: formatCommand(res, secs, stdout, stderr, saved, notes),
	}, nil
}

// saveOutputs saves the changed outputs as artifacts, announcing each, and
// returns what the model is told about those it skipped.
func (t *turn) saveOutputs(ctx context.Context, entries map[string]files.Entry, changed []string) ([]savedArtifact, []string, error) {
	saved := []savedArtifact{}
	var notes, skipped []string
	for _, p := range changed {
		if entries[p].Size > config.MaxOutputFileBytes {
			notes = append(notes, fmt.Sprintf("%s is larger than %d MB, so it was not saved as an artifact.", p, config.MaxOutputFileBytes>>20))
			continue
		}
		if len(saved) == config.MaxOutputsPerCommand {
			skipped = append(skipped, p)
			continue
		}
		data, err := t.readFile(ctx, config.OutputsDir+"/"+p)
		if err != nil {
			return nil, nil, err
		}
		a, err := t.saveOutput(p, data)
		if err != nil {
			return nil, nil, err
		}
		t.send("artifact", map[string]any{"artifact": a})
		saved = append(saved, savedArtifact{ArtifactID: a.ID, Title: a.Title, Version: a.Version})
	}
	if len(skipped) > 0 {
		notes = append(notes, fmt.Sprintf("Only %d files are saved per command; these were not: %s.",
			config.MaxOutputsPerCommand, strings.Join(skipped, ", ")))
	}
	return saved, notes, nil
}

// saveOutput saves one output: a new version of the artifact its path
// became before, or a new artifact when there is none (or it was deleted,
// or the file is now another kind of artifact).
func (t *turn) saveOutput(p string, data []byte) (*store.Artifact, error) {
	c := outputContent(p, data)
	id, err := t.s.db.OutputArtifact(t.chatID, p)
	if err != nil {
		return nil, err
	}
	if id != "" {
		a, err := t.s.db.Artifact(id)
		if err != nil {
			return nil, err
		}
		if a != nil && a.Kind == c.Kind && a.Language == c.Language {
			return t.s.db.ReviseArtifact(t.chatID, id, nil, c)
		}
	}
	a, err := t.s.db.CreateArtifactWith(t.chatID, cleanTitle(p), c)
	if err != nil {
		return nil, err
	}
	return a, t.s.db.SetOutputArtifact(t.chatID, p, a.ID)
}

// outputContent is what an output becomes: a text artifact, or a file with
// the preview made from it. A preview that can't be made is left out.
func outputContent(p string, data []byte) store.ArtifactContent {
	if text, ok := files.AsText(p, data); ok {
		return store.ArtifactContent{Kind: text.Kind, Language: text.Language, Content: string(data)}
	}
	kind := files.PreviewKind(p)
	var preview []byte
	if kind == config.PreviewSheet {
		var err error
		if preview, err = files.MakeSheetPreview(p, data); err != nil {
			kind, preview = "", nil
		}
	}
	info := files.NewInfo(p, len(data), kind)
	return store.ArtifactContent{Kind: config.KindFile, File: &info, Data: data, Preview: preview}
}

// formatCommand is what the model reads of a finished command.
func formatCommand(res commandResult, timeoutSecs int, stdout, stderr string, saved []savedArtifact, notes []string) string {
	var b strings.Builder
	switch {
	case res.TimedOut:
		fmt.Fprintf(&b, "Timed out: the command ran longer than %d seconds and was stopped.", timeoutSecs)
	case res.ExitCode != nil:
		fmt.Fprintf(&b, "Exit code: %d", *res.ExitCode)
	case res.Signal != nil:
		fmt.Fprintf(&b, "Killed by signal %d", *res.Signal)
	}
	for _, s := range []struct{ name, text string }{{"stdout", stdout}, {"stderr", stderr}} {
		if s.text != "" {
			fmt.Fprintf(&b, "\n\n%s:\n%s", s.name, s.text)
		}
	}
	if len(saved) > 0 {
		b.WriteString("\n\nSaved as artifacts the user can open and download:")
		for _, a := range saved {
			fmt.Fprintf(&b, "\n- %s (id %s, version %d)", a.Title, a.ArtifactID, a.Version)
		}
	}
	if len(notes) > 0 {
		b.WriteString("\n\nNotes:\n" + strings.Join(notes, "\n"))
	}
	return b.String()
}

// ---------------- view_file ----------------

//go:embed render.py
var renderScript []byte

// workspacePath makes a path the model gave absolute: relative ones are in the workspace.
func workspacePath(p string) string {
	if !path.IsAbs(p) {
		p = config.WorkspaceDir + "/" + p
	}
	return path.Clean(p)
}

// viewFile renders pages of a PDF, or an image, for the model to look at.
// The images go to the model only, with the call's output.
func (t *turn) viewFile(ctx context.Context, raw json.RawMessage) (outcome, error) {
	var args struct{ Path, Pages string }
	if err := parseArgs(raw, &args); err != nil {
		return outcome{}, err
	}
	if strings.TrimSpace(args.Path) == "" {
		return outcome{}, failTool("path is empty.")
	}
	file := workspacePath(strings.TrimSpace(args.Path))
	if ext := files.Ext(file); ext != ".pdf" && !slices.Contains(config.ViewableImages, ext) {
		return outcome{}, failTool("view_file shows images (PNG, JPEG, GIF, WebP, SVG) and PDFs only, not %s files. "+
			"To check another document, look at its content with a command instead.", strings.TrimPrefix(ext, "."))
	}
	first, last, err := files.ParsePages(args.Pages)
	if err != nil {
		return outcome{}, failTool("%v", err)
	}
	if err := t.prepareWorkspace(ctx); err != nil {
		return outcome{}, err
	}
	res, err := t.exec(ctx, execRequest{
		Command: fmt.Sprintf("python3 - %s %d %d %d %d", files.Quote(file), first, last, config.ViewDPI, config.ViewMaxPx),
		Input:   renderScript,
		Cwd:     config.WorkspaceDir,
	})
	if err != nil {
		return outcome{}, err
	}
	if res.ExitCode != nil && *res.ExitCode == config.RenderRefusedExit {
		return outcome{}, failTool("%s", strings.TrimSpace(res.Stderr))
	}
	var rendered struct {
		Total, First, Last int
		Pages              []string
	}
	if res.ExitCode == nil || *res.ExitCode != 0 || json.Unmarshal([]byte(res.Stdout), &rendered) != nil {
		return outcome{}, sandboxFailure(fmt.Errorf("the pages couldn't be rendered: %s", strings.TrimSpace(res.Stderr)))
	}
	images := make([]prompt.Image, len(rendered.Pages))
	for i, page := range rendered.Pages {
		images[i] = prompt.Image{MediaType: "image/png", Data: page}
	}
	shown := strings.TrimPrefix(file, config.WorkspaceDir+"/")
	return outcome{
		result: map[string]any{"path": shown, "pages": len(images)},
		output: fmt.Sprintf("%s: page %d to %d of %d.", file, rendered.First, rendered.Last, rendered.Total),
		images: images,
	}, nil
}

// ---------------- copy_artifact ----------------

// copyArtifact writes one of the chat's artifacts, at a version, into the
// workspace's artifacts folder.
func (t *turn) copyArtifact(ctx context.Context, raw json.RawMessage) (outcome, error) {
	var args struct {
		ID      string
		Version int
	}
	if err := parseArgs(raw, &args); err != nil {
		return outcome{}, err
	}
	id := strings.TrimSpace(args.ID)
	a, err := t.s.db.Artifact(id)
	if err != nil {
		return outcome{}, err
	}
	if a == nil || a.ChatID != t.chatID {
		return outcome{}, failTool("There is no artifact %s in this chat.", id)
	}
	version, title, content, file := a.Version, a.Title, a.Content, a.File
	if args.Version != 0 && args.Version != a.Version {
		versions, err := t.s.db.ArtifactVersions(id)
		if err != nil {
			return outcome{}, err
		}
		i := slices.IndexFunc(versions, func(v *store.ArtifactVersion) bool { return v.Version == args.Version })
		if i < 0 {
			return outcome{}, failTool("Artifact %s has no version %d.", id, args.Version)
		}
		v := versions[i]
		version, title, content, file = v.Version, v.Title, v.Content, v.File
	}
	data, name := []byte(content), files.TextFileName(title, a.Kind, a.Language)
	if file != nil {
		blob, err := t.s.db.ArtifactBlob(id, version)
		if err != nil {
			return outcome{}, err
		}
		if blob == nil {
			return outcome{}, failTool("Artifact %s has no version %d.", id, version)
		}
		data, name = blob.Data, path.Base(file.Name)
	}
	if err := t.prepareWorkspace(ctx); err != nil {
		return outcome{}, err
	}
	dest := config.ArtifactsDir + "/" + name
	if err := t.writeFile(ctx, dest, data); err != nil {
		return outcome{}, err
	}
	return outcome{
		result: map[string]any{"artifactId": id, "title": title, "version": version, "path": dest},
		output: fmt.Sprintf("Copied artifact %s (%s), version %d, to %s.", id, title, version, dest),
	}, nil
}
