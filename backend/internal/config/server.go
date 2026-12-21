// Package config holds Klean's compiled-in defaults and limits in one place.
//
// There is no config file: Klean stays a single executable. The few settings
// meant to change at run time are flags and environment variables (see
// backend/main.go), which take their defaults from here; everything else is
// tuned by editing these constants.
package config

import "time"

// Startup and the HTTP server.
const (
	DefaultHost        = "127.0.0.1" // --host / KLEAN_HOST
	DefaultPort        = 8787        // --port / KLEAN_PORT
	DefaultCORSOrigins = "*"         // KLEAN_CORS, comma-separated origins

	// AppID is reported by /api/health, so a second copy started on the same
	// port recognises the one already running.
	AppID = "klean"

	ReadHeaderTimeout  = 10 * time.Second // slow-loris guard on incoming requests
	ShutdownTimeout    = 3 * time.Second  // grace period for open requests on Ctrl+C
	HealthCheckTimeout = 2 * time.Second  // asking a running copy whether it is Klean

	// The desktop app runs the server with a token (KLEAN_TOKEN) that every
	// request must carry. The window opens SessionPath?TokenParam=<token>
	// once, which keeps the token in TokenCookie and goes on to the UI.
	SessionPath = "/api/session"
	TokenParam  = "token"
	TokenCookie = "klean_token"

	// FakeProviderPort is where `go run ./backend/cmd/fakeprovider` listens
	// when no port is given.
	FakeProviderPort = "9100"
	// FakeProviderCompletionsArg, given after the port, makes the fake
	// provider one without the Responses API.
	FakeProviderCompletionsArg = "completions"
)

// Limits on what the API accepts.
const (
	MaxRequestBody = 10 << 20 // bytes in a JSON request body

	// Images attached to a message.
	MaxImagesPerMessage = 8
	MaxImageBytes       = 5 << 20 // per image, decoded
	// Text files attached to a message.
	MaxFilesPerMessage = 8
	MaxFileBytes       = 512 << 10 // per file, as UTF-8
	FileNameMaxChars   = 200
	// MaxMessageBody is the body limit of a sent message: the most images
	// it may carry, in base64 (4 bytes for every 3), and the most file text
	// (doubled for JSON escaping), on top of its text.
	MaxMessageBody = MaxRequestBody + MaxImagesPerMessage*MaxImageBytes*4/3 + MaxFilesPerMessage*MaxFileBytes*2
	// ImageMB is MaxImageBytes as error messages state it.
	ImageMB = MaxImageBytes >> 20
	// ImageCacheControl: an image never changes once saved, so the browser may keep it.
	ImageCacheControl = "private, max-age=31536000, immutable"

	ProviderNameMaxChars = 80
	ChatTitleMaxChars    = 200
	// MaxPreferencesBytes caps the UI's saved preferences (theme, fonts…) as JSON.
	MaxPreferencesBytes = 64 << 10
	PresetNameMaxChars  = 80

	// Skills: a name the model calls it by, a line saying when to use it,
	// and the instructions it loads on demand.
	SkillNameMaxChars         = 64
	SkillNamePattern          = "^[a-z0-9-]+$"
	SkillDescriptionMaxChars  = 1024
	SkillInstructionsMaxChars = 100_000

	// Who saved a version of a skill: the user in Settings (or by restoring
	// an older version), or the assistant with a change the user approved.
	SkillSourceUser      = "user"
	SkillSourceAssistant = "assistant"

	MinTemperature = 0.0
	MaxTemperature = 2.0

	MinContextWindow = 512
	MaxContextWindow = 2_000_000
)

// ImageTypes are the media types a message's images may have.
var ImageTypes = []string{"image/png", "image/jpeg", "image/webp", "image/gif"}

// ImageExtensions is the extension an attached image is written to the sandbox with, by media type.
var ImageExtensions = map[string]string{"image/png": ".png", "image/jpeg": ".jpg", "image/webp": ".webp", "image/gif": ".gif"}

// ImageFileName names the nth attached image of a chat in the sandbox's uploads folder, with its extension.
const ImageFileName = "image-%d%s"
