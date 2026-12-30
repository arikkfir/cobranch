package code

import (
	"path"
	"strings"
)

// languageByExtension names the language of a file by its extension, in lower case. It holds the languages that people
// write programs, pages and queries in. Prose, such as Markdown, and data, such as JSON and YAML, are in none.
var languageByExtension = map[string]string{
	".asm": "Assembly", ".s": "Assembly",
	".astro": "Astro",
	".awk":   "Awk",
	".bat":   "Batchfile", ".cmd": "Batchfile",
	".bzl": "Starlark", ".star": "Starlark",
	".c": "C", ".h": "C",
	".cc": "C++", ".cpp": "C++", ".cxx": "C++", ".hh": "C++", ".hpp": "C++", ".hxx": "C++",
	".clj": "Clojure", ".cljc": "Clojure", ".cljs": "Clojure",
	".cmake": "CMake",
	".cs":    "C#",
	".css":   "CSS",
	".cu":    "CUDA",
	".cue":   "CUE",
	".dart":  "Dart",
	".el":    "Emacs Lisp",
	".erl":   "Erlang", ".hrl": "Erlang",
	".ex": "Elixir", ".exs": "Elixir",
	".f": "Fortran", ".f90": "Fortran", ".f95": "Fortran",
	".fs": "F#", ".fsx": "F#",
	".glsl": "GLSL",
	".go":   "Go",
	".gql":  "GraphQL", ".graphql": "GraphQL", ".graphqls": "GraphQL",
	".gradle": "Groovy", ".groovy": "Groovy",
	".hcl": "HCL", ".tf": "HCL", ".tfvars": "HCL",
	".hs":  "Haskell",
	".htm": "HTML", ".html": "HTML",
	".java": "Java",
	".jl":   "Julia",
	".cjs":  "JavaScript", ".js": "JavaScript", ".jsx": "JavaScript", ".mjs": "JavaScript",
	".kt": "Kotlin", ".kts": "Kotlin",
	".less": "Less",
	".lisp": "Common Lisp",
	".lua":  "Lua",
	".m":    "Objective-C", ".mm": "Objective-C",
	".ml": "OCaml", ".mli": "OCaml",
	".nix": "Nix",
	".pas": "Pascal",
	".php": "PHP",
	".pl":  "Perl", ".pm": "Perl",
	".proto": "Protocol Buffers",
	".ps1":   "PowerShell", ".psm1": "PowerShell",
	".py": "Python", ".pyi": "Python", ".pyx": "Python",
	".r":    "R",
	".rb":   "Ruby",
	".rego": "Rego",
	".rkt":  "Racket",
	".rs":   "Rust",
	".sass": "Sass", ".scss": "Sass",
	".scala": "Scala", ".sc": "Scala",
	".bash": "Shell", ".sh": "Shell", ".zsh": "Shell",
	".sol":    "Solidity",
	".sql":    "SQL",
	".svelte": "Svelte",
	".swift":  "Swift",
	".tcl":    "Tcl",
	".tex":    "TeX",
	".cts":    "TypeScript", ".mts": "TypeScript", ".ts": "TypeScript", ".tsx": "TypeScript",
	".vb":   "Visual Basic",
	".vue":  "Vue",
	".wgsl": "WGSL",
	".zig":  "Zig",
}

// languageByName names the language of a file whose name says it, in lower case.
var languageByName = map[string]string{
	"cmakelists.txt": "CMake", "containerfile": "Dockerfile", "dockerfile": "Dockerfile", "gemfile": "Ruby",
	"gnumakefile": "Makefile", "jenkinsfile": "Groovy", "makefile": "Makefile", "rakefile": "Ruby",
}

// languageOf names the language that the file at p is written in, by its name or its extension; empty for prose, data
// and what isn't known. A header, .h, counts as C.
func languageOf(p string) string {
	name := strings.ToLower(path.Base(p))
	if language, ok := languageByName[name]; ok {
		return language
	}
	return languageByExtension[path.Ext(name)]
}
