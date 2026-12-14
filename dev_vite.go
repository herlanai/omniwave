//go:build vite

package main

import (
	"embed"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"time"

	"github.com/herlanai/omnilog"
)

// The Vite development server reads TSX directly, without an embedded build.
var assets embed.FS

func main() {
	s, err := newService(omnilog.New(os.Stderr))
	if err != nil {
		log.Fatal(err)
	}
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	mux := http.NewServeMux()
	mux.Handle("/api/", s)
	server := &http.Server{Handler: mux, ReadHeaderTimeout: 5 * time.Second}
	defer server.Close()
	go func() {
		if err := server.Serve(listener); err != nil && err != http.ErrServerClosed {
			log.Print(err)
		}
	}()
	vite := exec.Command("pnpm", "exec", "vite")
	vite.Env = append(os.Environ(), "OMNIWAVE_DEV_API=http://"+listener.Addr().String())
	vite.Stdin, vite.Stdout, vite.Stderr = os.Stdin, os.Stdout, os.Stderr
	if err := vite.Run(); err != nil {
		log.Fatal(err)
	}
}
