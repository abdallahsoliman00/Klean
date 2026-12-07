// Package files decides what the files of the sandbox become: their media
// type, whether they are text artifacts, the previews they get, and the
// names they are written under. Everything here is a pure function of its
// arguments; the server moves the bytes.
package files

import (
	"archive/zip"
	"bytes"
	"errors"
	"fmt"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"unicode/utf8"

	"klean/backend/internal/config"
)

// Info is what the UI is told about a file artifact's file.
type Info struct {
	Name      string  `json:"name"`
	MediaType string  `json:"mediaType"`
	Size      int     `json:"size"`
	Preview   *string `json:"preview"` // pdf, sheet, image or nil
}

// Ext is the name's extension in lower case, with its dot.
func Ext(name string) string { return strings.ToLower(path.Ext(name)) }

// MediaType is the media type of a file with that name.
func MediaType(name string) string {
	if t, ok := config.MediaTypes[Ext(name)]; ok {
		return t
	}
	return config.DefaultMediaType
}

// AsText reports which text artifact a file becomes, if any: its extension
// must be a text one and its bytes valid UTF-8 of at most MaxTextOutputBytes.
func AsText(name string, data []byte) (config.TextOutput, bool) {
	t, ok := config.TextOutputs[Ext(name)]
	if !ok || len(data) > config.MaxTextOutputBytes || !utf8.Valid(data) {
		return config.TextOutput{}, false
	}
	return t, true
}

// PreviewKind is the preview a file with that name gets, or "" for none.
func PreviewKind(name string) string { return config.Previews[Ext(name)] }

// NewInfo describes a file of size bytes whose preview is kind ("" for none).
func NewInfo(name string, size int, kind string) Info {
	info := Info{Name: name, MediaType: MediaType(name), Size: size}
	if kind != "" {
		info.Preview = &kind
	}
	return info
}

// Quote makes s one word for sh.
func Quote(s string) string { return "'" + strings.ReplaceAll(s, "'", `'\''`) + "'" }

var unsafeChars = regexp.MustCompile(`[\\/:*?"<>|\x00-\x1f]+`)

// SafeName makes a title usable as a file name: no separators or control
// characters, no leading dots, at most FileNameChars characters.
func SafeName(title string) string {
	name := strings.Join(strings.Fields(unsafeChars.ReplaceAllString(title, " ")), " ")
	if r := []rune(name); len(r) > config.FileNameChars {
		name = string(r[:config.FileNameChars])
	}
	name = strings.Trim(name, " .")
	if name == "" {
		return "artifact"
	}
	return name
}

// TextFileName is the file a text artifact is copied to: its title, with the
// extension of its kind or language unless the title already ends with it.
func TextFileName(title, kind, language string) string {
	ext, ok := config.KindExtensions[kind]
	if !ok {
		ext, ok = config.LanguageExtensions[strings.ToLower(language)]
	}
	if !ok {
		ext = config.FallbackExtension
	}
	name := SafeName(title)
	if strings.HasSuffix(strings.ToLower(name), ext) {
		return name
	}
	return name + ext
}

// Unique returns name, or "stem (n).ext" with the smallest n from 2 that
// isn't taken.
func Unique(name string, taken func(string) bool) string {
	if !taken(name) {
		return name
	}
	ext := path.Ext(name)
	stem := strings.TrimSuffix(name, ext)
	for n := 2; ; n++ {
		if c := fmt.Sprintf("%s (%d)%s", stem, n, ext); !taken(c) {
			return c
		}
	}
}

// Entry is a file in the outputs folder.
type Entry struct {
	Hash string
	Size int
}

// ListCommand prints every file under dir: "sha256  ./path" lines, then a
// line of "--", then "size ./path" lines.
func ListCommand(dir string) string {
	return fmt.Sprintf("mkdir -p %[1]s && cd %[1]s && find . -type f -exec sha256sum {} + && echo -- && find . -type f -exec stat -c '%%s %%n' {} +",
		Quote(dir))
}

// ParseListing reads ListCommand's output into entries by relative path.
// Paths with a newline in them can't be told apart and are left out.
func ParseListing(out string) map[string]Entry {
	entries := map[string]Entry{}
	hashes, sizes, _ := strings.Cut(out, "\n--\n")
	for _, line := range strings.Split(hashes, "\n") {
		if hash, p, ok := strings.Cut(line, "  ./"); ok && len(hash) == 64 {
			entries[p] = Entry{Hash: hash}
		}
	}
	for _, line := range strings.Split(sizes, "\n") {
		size, p, ok := strings.Cut(line, " ./")
		n, err := strconv.Atoi(size)
		if e, found := entries[p]; ok && err == nil && found {
			e.Size = n
			entries[p] = e
		}
	}
	return entries
}

// Changed lists the paths that are new in after or whose content changed, in order.
func Changed(before, after map[string]Entry) []string {
	var out []string
	for p, e := range after {
		if b, ok := before[p]; !ok || b.Hash != e.Hash {
			out = append(out, p)
		}
	}
	slices.Sort(out)
	return out
}

// ErrPages is view_file's message for a pages argument it can't read.
var ErrPages = errors.New(`pages must be a page number or a range like "1-3".`)

// ErrTooManyPages is view_file's message for more pages than one call shows.
var ErrTooManyPages = fmt.Errorf("Ask for at most %d pages at once.", config.MaxViewPages)

// ParsePages reads view_file's pages: "" (the first MaxViewPages), "2" or "1-3".
func ParsePages(spec string) (first, last int, err error) {
	spec = strings.ReplaceAll(spec, " ", "")
	if spec == "" {
		return 1, config.MaxViewPages, nil
	}
	a, b, isRange := strings.Cut(spec, "-")
	if first, err = strconv.Atoi(a); err != nil || first < 1 {
		return 0, 0, ErrPages
	}
	last = first
	if isRange {
		if last, err = strconv.Atoi(b); err != nil || last < first {
			return 0, 0, ErrPages
		}
	}
	if last-first+1 > config.MaxViewPages {
		return 0, 0, ErrTooManyPages
	}
	return first, last, nil
}

// zipMarkers is the part each Office upload must contain.
var zipMarkers = map[string]string{".docx": "word/document.xml", ".xlsx": "xl/workbook.xml", ".pptx": "ppt/presentation.xml"}

// CheckUpload reports whether data is a document of the kind its name says:
// the bytes are checked, not only the extension.
func CheckUpload(name string, data []byte) bool {
	ext := Ext(name)
	if !slices.Contains(config.UploadExtensions, ext) {
		return false
	}
	switch ext {
	case ".pdf":
		return bytes.HasPrefix(data, []byte("%PDF-"))
	case ".csv":
		return utf8.Valid(data)
	}
	r, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return false
	}
	for _, f := range r.File {
		if f.Name == zipMarkers[ext] {
			return true
		}
	}
	return false
}
