package server

import (
	"context"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/http"
	"strconv"
	"sync"

	"github.com/coder/websocket"

	"klean/backend/internal/config"
)

// serveWisp is the sandbox machines' network: a Wisp v1 proxy
// (https://github.com/MercuryWorkshop/wisp-protocol) that carries their TCP
// connections over one WebSocket. Every packet is a type byte, a
// little-endian stream id and a payload. Only TCP to the public internet is
// carried (Web.Dial); UDP streams are refused, and the machines need none:
// unkernel answers their DNS itself and connects by name.
func (s *Server) serveWisp(w http.ResponseWriter, r *http.Request) {
	conn, err := websocket.Accept(w, r, nil) // nil: the page must come from this server
	if err != nil {
		return
	}
	conn.SetReadLimit(config.MaxWispPacket)
	ctx, cancel := context.WithCancel(s.ctx)
	defer cancel()
	p := &wispProxy{ctx: ctx, conn: conn, dial: s.web.Dial, streams: map[uint32]*wispStream{}}
	defer p.closeAll()
	if p.send(wispContinue, 0, credit(config.WispBufferPackets)) != nil {
		return
	}
	for {
		_, msg, err := conn.Read(ctx)
		if err != nil {
			conn.CloseNow()
			return
		}
		if len(msg) >= 5 {
			p.handle(msg[0], binary.LittleEndian.Uint32(msg[1:5]), msg[5:])
		}
	}
}

// Packet types and the close reasons used here.
const (
	wispConnect  = 0x01
	wispData     = 0x02
	wispContinue = 0x03
	wispClose    = 0x04

	wispTCP = 0x01

	wispVoluntary   = 0x02
	wispNetError    = 0x03
	wispInvalid     = 0x41
	wispUnreachable = 0x42
)

type wispProxy struct {
	ctx  context.Context
	conn *websocket.Conn
	dial func(ctx context.Context, address string) (net.Conn, error)

	mu      sync.Mutex
	streams map[uint32]*wispStream
}

// wispStream is one TCP connection. Data from the client queues in out: it
// sends only as many packets as it has credit for, and gets more as they are
// written.
type wispStream struct {
	out    chan []byte
	ctx    context.Context
	cancel context.CancelFunc
}

func credit(n int) []byte { return binary.LittleEndian.AppendUint32(nil, uint32(n)) }

func (p *wispProxy) send(typ byte, id uint32, payload []byte) error {
	msg := binary.LittleEndian.AppendUint32([]byte{typ}, id)
	return p.conn.Write(p.ctx, websocket.MessageBinary, append(msg, payload...))
}

func (p *wispProxy) handle(typ byte, id uint32, payload []byte) {
	p.mu.Lock()
	st := p.streams[id]
	p.mu.Unlock()
	switch {
	case typ == wispConnect && st == nil && id != 0:
		p.open(id, payload)
	case typ == wispData && st != nil:
		// Full only when the client sent past its credit, as a CONTINUE
		// that crossed packets in flight lets it: then the reads wait.
		select {
		case st.out <- payload:
		case <-st.ctx.Done():
		}
	case typ == wispClose && st != nil:
		p.drop(id)
	}
}

// open starts a stream: dial, then copy both ways until either side ends.
func (p *wispProxy) open(id uint32, req []byte) {
	if len(req) < 3 || req[0] != wispTCP {
		_ = p.send(wispClose, id, []byte{wispInvalid})
		return
	}
	address := net.JoinHostPort(string(req[3:]), strconv.Itoa(int(binary.LittleEndian.Uint16(req[1:3]))))
	ctx, cancel := context.WithCancel(p.ctx)
	st := &wispStream{out: make(chan []byte, config.WispBufferPackets), ctx: ctx, cancel: cancel}
	p.mu.Lock()
	p.streams[id] = st
	p.mu.Unlock()
	go func() {
		remote, err := p.dial(ctx, address)
		if err != nil {
			p.end(id, wispUnreachable)
			return
		}
		context.AfterFunc(ctx, func() { remote.Close() })
		go p.write(ctx, id, st, remote)
		buf := make([]byte, config.WispReadBuffer)
		for {
			n, err := remote.Read(buf)
			if n > 0 && p.send(wispData, id, buf[:n]) != nil {
				break
			}
			if err != nil {
				reason := byte(wispVoluntary)
				if ctx.Err() == nil && !errors.Is(err, io.EOF) {
					reason = wispNetError
				}
				p.end(id, reason)
				return
			}
		}
		p.drop(id)
	}()
}

// write copies the client's data to the remote end, giving the client its
// credit back as packets are written.
func (p *wispProxy) write(ctx context.Context, id uint32, st *wispStream, remote net.Conn) {
	written := 0
	for {
		select {
		case data := <-st.out:
			if _, err := remote.Write(data); err != nil {
				p.end(id, wispNetError)
				return
			}
			if written++; written >= config.WispBufferPackets/2 && len(st.out) == 0 {
				written = 0
				if p.send(wispContinue, id, credit(config.WispBufferPackets)) != nil {
					return
				}
			}
		case <-ctx.Done():
			return
		}
	}
}

// end closes a stream and tells the client why.
func (p *wispProxy) end(id uint32, reason byte) {
	if p.drop(id) {
		_ = p.send(wispClose, id, []byte{reason})
	}
}

// drop closes a stream; it reports whether the stream was still open.
func (p *wispProxy) drop(id uint32) bool {
	p.mu.Lock()
	st := p.streams[id]
	delete(p.streams, id)
	p.mu.Unlock()
	if st != nil {
		st.cancel()
	}
	return st != nil
}

func (p *wispProxy) closeAll() {
	p.mu.Lock()
	defer p.mu.Unlock()
	for id, st := range p.streams {
		st.cancel()
		delete(p.streams, id)
	}
}
