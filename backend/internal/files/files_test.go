package files

import (
	"archive/zip"
	"bytes"
	"encoding/json"
	"strings"
	"testing"

	"github.com/xuri/excelize/v2"
)

func TestAsText(t *testing.T) {
	if o, ok := AsText("notes/a.MD", []byte("# hi")); !ok || o.Kind != "markdown" {
		t.Fatalf("markdown: %v %v", o, ok)
	}
	if o, ok := AsText("x.py", []byte("print(1)")); !ok || o.Language != "python" {
		t.Fatalf("python: %v %v", o, ok)
	}
	if _, ok := AsText("x.svg", []byte{0xff, 0xfe}); ok {
		t.Fatal("invalid UTF-8 became text")
	}
	if _, ok := AsText("x.docx", []byte("text")); ok {
		t.Fatal("docx became text")
	}
}

func TestNewInfo(t *testing.T) {
	i := NewInfo("charts/q1.png", 10, PreviewKind("charts/q1.png"))
	if i.MediaType != "image/png" || i.Preview == nil || *i.Preview != "image" {
		t.Fatalf("got %+v", i)
	}
	if i := NewInfo("a.zip", 1, PreviewKind("a.zip")); i.Preview != nil || i.MediaType != "application/zip" {
		t.Fatalf("zip: %+v", i)
	}
	if NewInfo("a.weird", 1, "").MediaType != "application/octet-stream" {
		t.Fatal("unknown type")
	}
}

func TestTextFileName(t *testing.T) {
	cases := map[[3]string]string{
		{"Report: Q1/Q2", "report", ""}: "Report Q1 Q2.html",
		{"main.py", "code", "python"}:   "main.py",
		{"Notes", "markdown", ""}:       "Notes.md",
		{"thing", "code", "brainfuck"}:  "thing.txt",
		{"..", "html", ""}:              "artifact.html",
	}
	for in, want := range cases {
		if got := TextFileName(in[0], in[1], in[2]); got != want {
			t.Errorf("TextFileName(%q) = %q, want %q", in, got, want)
		}
	}
}

func TestUnique(t *testing.T) {
	taken := map[string]bool{"budget.xlsx": true, "budget (2).xlsx": true}
	if got := Unique("budget.xlsx", func(n string) bool { return taken[n] }); got != "budget (3).xlsx" {
		t.Fatalf("got %q", got)
	}
	if got := Unique("new.csv", func(n string) bool { return taken[n] }); got != "new.csv" {
		t.Fatalf("got %q", got)
	}
}

func TestListing(t *testing.T) {
	h1, h2 := strings.Repeat("a", 64), strings.Repeat("b", 64)
	out := h1 + "  ./report.docx\n" + h2 + "  ./charts/q 1.png\n--\n120 ./report.docx\n7 ./charts/q 1.png\n"
	after := ParseListing(out)
	if after["charts/q 1.png"] != (Entry{h2, 7}) || after["report.docx"].Size != 120 {
		t.Fatalf("got %+v", after)
	}
	before := map[string]Entry{"report.docx": {h1, 120}}
	if got := Changed(before, after); len(got) != 1 || got[0] != "charts/q 1.png" {
		t.Fatalf("changed: %v", got)
	}
}

func TestParsePages(t *testing.T) {
	if a, b, err := ParsePages(""); err != nil || a != 1 || b != 5 {
		t.Fatal("default")
	}
	if a, b, err := ParsePages("2 - 4"); err != nil || a != 2 || b != 4 {
		t.Fatal("range")
	}
	if _, _, err := ParsePages("1-9"); err != ErrTooManyPages {
		t.Fatal("too many")
	}
	for _, bad := range []string{"x", "0", "3-1", "1-"} {
		if _, _, err := ParsePages(bad); err != ErrPages {
			t.Errorf("%q: %v", bad, err)
		}
	}
}

func TestCheckUpload(t *testing.T) {
	var buf bytes.Buffer
	z := zip.NewWriter(&buf)
	w, _ := z.Create("word/document.xml")
	_, _ = w.Write([]byte("<w/>"))
	_ = z.Close()
	if !CheckUpload("a.DOCX", buf.Bytes()) || CheckUpload("a.xlsx", buf.Bytes()) {
		t.Fatal("docx check")
	}
	if !CheckUpload("a.pdf", []byte("%PDF-1.7")) || CheckUpload("a.pdf", []byte("hello")) {
		t.Fatal("pdf check")
	}
	if !CheckUpload("a.csv", []byte("a,b")) || CheckUpload("a.csv", []byte{0xff}) || CheckUpload("a.txt", []byte("a")) {
		t.Fatal("csv check")
	}
}

func TestSheetPreviewCalculatesFormulas(t *testing.T) {
	f := excelize.NewFile()
	_ = f.SetSheetName("Sheet1", "Q1")
	_ = f.SetCellValue("Q1", "A1", "Item")
	_ = f.SetCellValue("Q1", "B1", 1200)
	_ = f.SetCellValue("Q1", "B2", 300)
	_ = f.SetCellFormula("Q1", "B3", "SUM(B1:B2)") // saved without its value, as openpyxl does
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatal(err)
	}
	raw, err := MakeSheetPreview("budget.xlsx", buf.Bytes())
	if err != nil {
		t.Fatal(err)
	}
	var p SheetPreview
	_ = json.Unmarshal(raw, &p)
	if len(p.Sheets) != 1 || p.Sheets[0].Name != "Q1" || len(p.Sheets[0].Rows) != 3 {
		t.Fatalf("got %s", raw)
	}
	if v := p.Sheets[0].Rows[2][1]; v == nil || *v != "1500" {
		t.Fatalf("formula: %s", raw)
	}
	if p.Sheets[0].Rows[1][0] != nil {
		t.Fatalf("empty cell: %s", raw)
	}
}

func TestCSVPreview(t *testing.T) {
	raw, err := MakeSheetPreview("dir/costs.csv", []byte("\xEF\xBB\xBFa,b\n1\n"))
	if err != nil {
		t.Fatal(err)
	}
	var p SheetPreview
	_ = json.Unmarshal(raw, &p)
	s := p.Sheets[0]
	if s.Name != "costs" || *s.Rows[0][0] != "a" || s.Rows[1][1] != nil || s.Truncated {
		t.Fatalf("got %s", raw)
	}
}
