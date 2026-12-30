package markdown

import (
	"errors"
	"strings"
	"testing"
)

// knownPath answers the paths of a repository that holds cmd/server, a directory, main.go and "a (b).go".
func knownPath(path string) string {
	switch path {
	case "cmd/server":
		return "cmd/server/"
	case "main.go", "a (b).go":
		return path
	}
	return ""
}

// TestClean checks what stays of the Markdown a model wrote.
func TestClean(t *testing.T) {
	for _, tt := range []struct {
		name string
		src  string
		want string
	}{
		{name: "words, headings and emphasis", src: "Runs **every** *job*, ~~twice~~.\n\n## Layout\n\nTwo\nlines.  \nAnd one.\n",
			want: "Runs **every** *job*, ~~twice~~.\n\n## Layout\n\nTwo\nlines.\nAnd one."},
		{name: "lists, one in another", src: "* one\n* two\n  * inner\n\n3. third\n4. fourth\n", want: "- one\n- two\n  - inner\n\n3. third\n4. fourth"},
		{name: "code", src: "Run `make ``it`.\n\n```sh\nmake test\n```\n\n    indented\n", want: "Run ```make ``it```.\n\n```sh\nmake test\n```\n\n```\nindented\n```"},
		{name: "code that holds a fence", src: "````\n```\n[x](http://evil.example)\n```\n````\n", want: "````\n```\n[x](http://evil.example)\n```\n````"},
		{name: "a quote", src: "> said\n> twice\n>\n> again\n", want: "> said\n> twice\n>\n> again"},
		{name: "links to the repository", src: "[Server](cmd/server), [`main`](./main.go) and [odd](<a (b).go>).",
			want: "[Server](./cmd/server/), [`main`](./main.go) and [odd](./a%20%28b%29.go)."},
		{name: "links to what the repository lacks, or above it", src: "[gone](gone.go) [up](../../secret) [root](/cmd/server) [top](#layout)", want: "gone up [root](./cmd/server/) top"},
		{name: "links elsewhere", src: "[a](https://evil.example/x) [b](//evil.example) [c](javascript:alert(1)) [d][ref] [e](mailto:x@evil.example)\n\n[ref]: https://evil.example\n",
			want: "a b c d e"},
		{name: "addresses written out", src: "See https://evil.example/x and <https://evil.example>, www.evil.example or x@evil.example.",
			want: "See `https://evil.example/x` and `https://evil.example`, `www.evil.example` or `x@evil.example`."},
		{name: "pictures", src: "Before ![alt](https://evil.example/p.png) after.\n\n![][p]\n\n[p]: x.png\n", want: "Before  after."},
		{name: "HTML", src: "A <b onclick=x>word</b>.\n\n<script>alert(1)</script>\n\n<!-- hidden -->\n\nEnd.", want: "A word.\n\nEnd."},
		{name: "a table and a line", src: "| a | b |\n| --- | --- |\n| 1 | 2 |\n\n---\n\nEnd.", want: "End."},
		{name: "a heading of a picture", src: "# ![x](y.png)\n\nEnd.", want: "End."},
		{name: "nothing", src: " \n", want: ""},
	} {
		t.Run(tt.name, func(t *testing.T) {
			r := New(nil, nil)
			got, err := r.Clean(tt.src, knownPath)
			if err != nil || got != tt.want {
				t.Fatalf("Clean() = %q, %v; want %q", got, err, tt.want)
			}
			again, err := r.Clean(got, func(path string) string { return knownPath(strings.TrimSuffix(path, "/")) })
			if err != nil || again != got {
				t.Errorf("Clean() of what it answered = %q, %v; want it unchanged", again, err)
			}
		})
	}
}

// TestCleanRefuses checks texts whose parts join, once something between them went, into what Clean takes out.
func TestCleanRefuses(t *testing.T) {
	for _, src := range []string{
		"!<b>[x](main.go)",
		"[x]<b>(https://evil.example)",
		"[x]<i>(//evil.example)",
		"<<b>script>alert(1)",
		"https:<b>//evil.example/path",
	} {
		if got, err := New(nil, nil).Clean(src, knownPath); !errors.Is(err, errUnclean) {
			t.Errorf("Clean(%q) = %q, %v; want errUnclean", src, got, err)
		}
	}
}
