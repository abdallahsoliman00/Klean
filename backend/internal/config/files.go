package config

import "time"

// The sandbox's workspace: the folder on the chat's persistent disk where
// commands run, the user's documents arrive and the files the model makes
// for the user are collected. See docs/usage.md.
const (
	WorkspaceDir = "/workspace"
	UploadsDir   = WorkspaceDir + "/uploads"   // documents the user attached
	ArtifactsDir = WorkspaceDir + "/artifacts" // copy_artifact's copies
	OutputsDir   = WorkspaceDir + "/outputs"   // every file here becomes an artifact

	// SandboxHelperTimeout is the timeout of the commands Klean runs itself:
	// listing outputs, reading and writing files, rendering pages.
	SandboxHelperTimeout = 120 * time.Second
)

// Outputs becoming artifacts.
const (
	MaxOutputFileBytes   = 25 << 20 // larger outputs are not saved
	MaxOutputsPerCommand = 20       // artifacts one command may make or update
	// An output with a text extension becomes a text artifact when it is
	// valid UTF-8 of at most this size; otherwise a file artifact.
	MaxTextOutputBytes = 512 << 10
)

// MaxSandboxMessage caps a message from the window: a result carries a
// command's outputs, or a file read back as base64 (4 bytes for every 3).
const MaxSandboxMessage = MaxOutputFileBytes*4/3 + 8<<20

// view_file.
const (
	MaxViewPages = 5    // pages one call may show
	ViewDPI      = 110  // PDF pages are rendered at about this resolution
	ViewMaxPx    = 1600 // the longer side of a page image, at most
)

// Sheet previews of xlsx, xlsm and csv files.
const (
	MaxSheetRows = 1000
	MaxSheetCols = 100
)

// Documents the user uploads into the sandbox.
const (
	MaxUploadBytes       = 20 << 20
	MaxUploadsPerMessage = 8
	// An upload not attached to a message within this time is deleted.
	UploadRetention = 24 * time.Hour
	// MaxUploadBody is the body limit of POST /api/uploads: the largest files and their multipart framing.
	MaxUploadBody = MaxUploadsPerMessage*MaxUploadBytes + 1<<20
)

// UploadExtensions are the documents that can be uploaded, by extension. The
// bytes are checked too: see server/uploads.go.
var UploadExtensions = []string{".docx", ".xlsx", ".pptx", ".pdf", ".csv"}

// FileCacheControl is sent with a version's file or preview: a version never changes.
const FileCacheControl = ImageCacheControl

// Kinds of preview a file artifact may have.
const (
	PreviewPDF   = "pdf"
	PreviewSheet = "sheet"
	PreviewImage = "image"
)

// KindFile is the artifact kind of a file made in the sandbox.
const KindFile = "file"

// TextOutput is the text artifact a file with that extension becomes.
type TextOutput struct{ Kind, Language string }

// TextOutputs maps an extension to the text artifact a file with it becomes.
var TextOutputs = map[string]TextOutput{
	".html": {"html", ""}, ".htm": {"html", ""},
	".svg": {"svg", ""},
	".md":  {"markdown", ""}, ".markdown": {"markdown", ""},
	".txt": {"code", "text"},
	".py":  {"code", "python"}, ".js": {"code", "javascript"}, ".mjs": {"code", "javascript"},
	".ts": {"code", "typescript"}, ".jsx": {"code", "jsx"}, ".tsx": {"code", "tsx"},
	".json": {"code", "json"}, ".css": {"code", "css"}, ".scss": {"code", "scss"},
	".sh": {"code", "bash"}, ".sql": {"code", "sql"}, ".yaml": {"code", "yaml"}, ".yml": {"code", "yaml"},
	".toml": {"code", "toml"}, ".xml": {"code", "xml"}, ".java": {"code", "java"}, ".kt": {"code", "kotlin"},
	".c": {"code", "c"}, ".h": {"code", "c"}, ".cpp": {"code", "cpp"}, ".cs": {"code", "csharp"},
	".go": {"code", "go"}, ".rs": {"code", "rust"}, ".rb": {"code", "ruby"}, ".php": {"code", "php"},
	".swift": {"code", "swift"}, ".lua": {"code", "lua"}, ".r": {"code", "r"}, ".pl": {"code", "perl"},
	".dart": {"code", "dart"}, ".scala": {"code", "scala"}, ".hs": {"code", "haskell"}, ".ex": {"code", "elixir"},
	".zig": {"code", "zig"}, ".ps1": {"code", "powershell"}, ".tex": {"code", "latex"},
}

// MediaTypes maps an extension to its media type; others are DefaultMediaType.
var MediaTypes = map[string]string{
	".pdf":  "application/pdf",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".xlsm": "application/vnd.ms-excel.sheet.macroEnabled.12",
	".pptx": "application/vnd.openxmlformats-officedocument.presentationml.presentation",
	".doc":  "application/msword",
	".xls":  "application/vnd.ms-excel",
	".ppt":  "application/vnd.ms-powerpoint",
	".odt":  "application/vnd.oasis.opendocument.text",
	".ods":  "application/vnd.oasis.opendocument.spreadsheet",
	".odp":  "application/vnd.oasis.opendocument.presentation",
	".rtf":  "application/rtf",
	".csv":  "text/csv",
	".tsv":  "text/tab-separated-values",
	".txt":  "text/plain",
	".md":   "text/markdown",
	".json": "application/json",
	".html": "text/html",
	".htm":  "text/html",
	".xml":  "application/xml",
	".png":  "image/png",
	".jpg":  "image/jpeg",
	".jpeg": "image/jpeg",
	".gif":  "image/gif",
	".webp": "image/webp",
	".svg":  "image/svg+xml",
	".zip":  "application/zip",
}

const DefaultMediaType = "application/octet-stream"

// Previews maps an extension to the preview its files get when saved. Word
// and PowerPoint files would need LibreOffice to become PDFs, which the
// sandbox doesn't have, so they get none.
var Previews = map[string]string{
	".pdf":  PreviewPDF,
	".xlsx": PreviewSheet, ".xlsm": PreviewSheet, ".csv": PreviewSheet,
	".png": PreviewImage, ".jpg": PreviewImage, ".jpeg": PreviewImage, ".gif": PreviewImage,
	".webp": PreviewImage, ".svg": PreviewImage,
}

// ViewableImages are the image extensions view_file shows as one page.
var ViewableImages = []string{".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"}

// copy_artifact: the extension a text artifact is written with, by kind and
// then by code language; others get FallbackExtension.
var KindExtensions = map[string]string{"html": ".html", "svg": ".svg", "markdown": ".md", "report": ".html"}

var LanguageExtensions = map[string]string{
	"python": ".py", "py": ".py", "javascript": ".js", "js": ".js", "typescript": ".ts", "ts": ".ts",
	"jsx": ".jsx", "tsx": ".tsx", "go": ".go", "golang": ".go", "rust": ".rs", "c": ".c", "cpp": ".cpp",
	"c++": ".cpp", "csharp": ".cs", "c#": ".cs", "java": ".java", "kotlin": ".kt", "swift": ".swift",
	"ruby": ".rb", "php": ".php", "bash": ".sh", "shell": ".sh", "sh": ".sh", "zsh": ".sh",
	"powershell": ".ps1", "sql": ".sql", "json": ".json", "yaml": ".yml", "yml": ".yml", "toml": ".toml",
	"xml": ".xml", "html": ".html", "css": ".css", "scss": ".scss", "markdown": ".md", "lua": ".lua",
	"r": ".r", "perl": ".pl", "dart": ".dart", "scala": ".scala", "haskell": ".hs", "elixir": ".ex",
	"zig": ".zig", "latex": ".tex", "text": ".txt",
}

const (
	FallbackExtension = ".txt"
	// FileNameChars caps a file name made from an artifact's title.
	FileNameChars = 80
)

// RenderRefusedExit is the exit status of view_file's renderer (server/render.py)
// for a problem the model should be told about, with the message on stderr.
const RenderRefusedExit = 2

// ToolImagesNote introduces the images a tool call showed the model, sent as
// a user message after the call's output. Its verb is the tool's name.
const ToolImagesNote = "The images %s returned:"
