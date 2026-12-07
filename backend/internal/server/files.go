package server

import (
	"fmt"
	"net/http"
	"path/filepath"
	"strings"
	"unicode/utf8"

	"klean/backend/internal/config"
	"klean/backend/internal/files"
	"klean/backend/internal/store"
)

// parseFiles checks a message's text files: their number, size and that they
// are text. Names are cut to the base name, as the model only needs that.
func parseFiles(in []store.File) ([]store.File, error) {
	if len(in) > config.MaxFilesPerMessage {
		return nil, errorf(http.StatusUnprocessableEntity, "A message can have at most %d files.", config.MaxFilesPerMessage)
	}
	out := make([]store.File, 0, len(in))
	for i, f := range in {
		name := cleanFileName(f.Name, fmt.Sprintf("file-%d.txt", i+1))
		if len(f.Text) > config.MaxFileBytes {
			return nil, errorf(http.StatusUnprocessableEntity, "%s is too large: a file may be at most %d KB.", name, config.MaxFileBytes>>10)
		}
		if !utf8.ValidString(f.Text) || strings.ContainsRune(f.Text, 0) {
			return nil, errorf(http.StatusUnprocessableEntity, "%s isn't a text file. Only text files can be attached.", name)
		}
		out = append(out, store.File{Name: name, Text: f.Text})
	}
	return out, nil
}

// cleanFileName cuts a file name the browser sent to its base name, on one
// line and not too long; fallback stands in for a name with nothing left.
func cleanFileName(name, fallback string) string {
	name = cleanTitle(filepath.Base(strings.ReplaceAll(name, `\`, "/")))
	if r := []rune(name); len(r) > config.FileNameMaxChars {
		name = string(r[:config.FileNameMaxChars])
	}
	if name == "" || name == "." || name == "/" {
		return fallback
	}
	return name
}

// withFiles is a user message as the model reads it: each attached file in a
// <file> block, then the message's own text.
func withFiles(content string, files []store.File) string {
	if len(files) == 0 {
		return content
	}
	var b strings.Builder
	for _, f := range files {
		fmt.Fprintf(&b, "<file name=%q>\n%s\n</file>\n\n", f.Name, strings.TrimRight(f.Text, "\n"))
	}
	b.WriteString(content)
	return b.String()
}

// withUploads adds a line for each file of the message that the sandbox's
// uploads folder holds: the model finds it there.
func withUploads(content string, uploads []sandboxFile) string {
	if len(uploads) == 0 {
		return content
	}
	var b strings.Builder
	for _, u := range uploads {
		fmt.Fprintf(&b, "[Uploaded file: %s/%s]\n", config.UploadsDir, u.name)
	}
	if content != "" {
		b.WriteString("\n" + content)
	}
	return strings.TrimRight(b.String(), "\n")
}

// sandboxFile is something the user attached, as the sandbox's uploads folder holds it.
type sandboxFile struct {
	name     string // its name in config.UploadsDir
	size     int
	uploadID string // a document: its bytes are the upload's, read when they are written
	data     []byte // an image or a text file: its bytes
}

// sandboxFiles names everything the chat's messages carry in the uploads
// folder, by message id. A document keeps the name it was given when it was
// sent; images (image-1.png, image-2.jpg…) and text files then take the first
// free name, in the order they were sent. imageData holds the images' bytes by id.
func sandboxFiles(history []*store.Message, imageData map[string][]byte) map[string][]sandboxFile {
	taken := map[string]bool{}
	for _, m := range history {
		for _, u := range m.Uploads {
			taken[u.SandboxName] = true
		}
	}
	claim := func(name string) string {
		name = files.Unique(name, func(n string) bool { return taken[n] })
		taken[name] = true
		return name
	}
	out := map[string][]sandboxFile{}
	images := 0
	for _, m := range history {
		var list []sandboxFile
		for _, u := range m.Uploads {
			list = append(list, sandboxFile{name: u.SandboxName, size: u.Size, uploadID: u.ID})
		}
		for _, img := range m.Images {
			images++
			data := imageData[img.ID]
			name := claim(fmt.Sprintf(config.ImageFileName, images, config.ImageExtensions[img.MediaType]))
			list = append(list, sandboxFile{name: name, size: len(data), data: data})
		}
		for _, f := range m.Files {
			list = append(list, sandboxFile{name: claim(f.Name), size: len(f.Text), data: []byte(f.Text)})
		}
		if len(list) > 0 {
			out[m.ID] = list
		}
	}
	return out
}
