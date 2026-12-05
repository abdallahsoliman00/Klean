package config

import "time"

// run_command: shell commands in a Linux machine (unkernel) that the open UI
// runs, one per chat. The machine boots on the chat's first command and
// shuts down when the chat has run none for SandboxIdleTimeout; its files are
// kept on the chat's own disk in the browser, so a later command finds them.
const (
	SandboxIdleTimeout = 60 * time.Second

	// The timeout of one command, in seconds: the model may ask for one up to the maximum.
	DefaultCommandTimeout = 120
	MaxCommandTimeout     = 900
	// SandboxBootAllowance is added to a command's timeout before the server
	// gives up on the window, since the first command also boots the machine.
	SandboxBootAllowance = 2 * time.Minute

	// What the model is shown of a command's stdout and of its stderr, each.
	// Longer output keeps its start and end.
	MaxCommandOutputChars = 16_000
	// MaxSandboxMessage caps a message from the window (a result carries both outputs).
	MaxSandboxMessage = 8 << 20
)

// Paths of the sandbox's WebSockets.
const (
	// SandboxPath is where the open UI offers to run commands.
	SandboxPath = "/api/sandbox"
	// WispPath is the machines' network: a Wisp proxy (wisp-protocol v1) to
	// the public internet. It refuses this computer and private networks.
	WispPath = "/api/wisp"
)

// The Wisp proxy.
const (
	// WispBufferPackets is how many packets of one stream the client may send
	// before the proxy tells it to go on.
	WispBufferPackets = 128
	WispDialTimeout   = 15 * time.Second
	WispReadBuffer    = 32 << 10 // bytes read from a remote connection at a time
	MaxWispPacket     = 1 << 20  // bytes in one packet from the client
)
