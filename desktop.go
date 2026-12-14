//go:build !vite

package main

import "embed"

//go:generate pnpm build
//go:embed web-dist
var assets embed.FS

func main() { runDesktop() }
