// The colours of a file's lines: which words of a text are comments, strings and keywords in its language, for the Code
// lines of its page (lib/ui/code.js codeLines). It reads a text once, from its start, by its language's marks alone, so
// it is right about what is written in ordinary ways and knows no grammar: a language it doesn't know, and a text too
// long to read while its reader waits, stay in one colour.

const maxLength = 200_000; // of a text whose words are told apart, in characters

// The marks that languages share, each the source of a regular expression.
const slashes = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`, dashes = String.raw`--[^\n]*`, block = String.raw`\/\*[\s\S]*?(?:\*\/|$)`;
const hash = String.raw`(?<![^\s;|&(])#[^\n]*`; // which opens a comment only where a word may start, unlike in $# and in an address
const double = String.raw`"(?:[^"\\\n]|\\.)*"`, single = String.raw`'(?:[^'\\\n]|\\.)*'`, rune = String.raw`'(?:[^'\\\n]|\\[^'\n]+|\\')'`;
const tripled = String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)`;
const template = "`(?:[^`\\\\]|\\\\[\\s\\S])*`", raw = "`[^`]*`";
// A quote opens a string in YAML and in a shell only where a word starts, unlike the apostrophe of a plain word.
const wordStart = String.raw`(?<![\w)\]}])`;
// The strings whose quotes a backslash escapes. One that nothing closes is plain, and so are the quotes in it: read again
// from each of them, a long line of escaped quotes would hold up its page.
const escaping = [double, single, template, wordStart + double, wordStart + single];
const unclosed = (strings) => strings.filter((source) => escaping.includes(source)).map((source) => source.slice(0, -1));
// A regular expression of JavaScript's, whose quotes and slashes open nothing: it stands where a value may. A class in it
// is held to a length for the reason unclosed gives.
const pattern = String.raw`(?=\/[^/*])(?<=(?:^|[=(,:;!&|?{}[\]+*~^<>]|\breturn|=>)\s*)\/(?:[^/\\[\n]|\\.|\[(?:[^\]\\\n]|\\.){0,200}\])+\/`;

const words = (list) => new Set(list.split(" "));
const script = "as async await break case catch class const continue debugger default delete do else export extends false finally for from function get if import in instanceof let new null of return set static super switch this throw true try typeof undefined var void while with yield";
const cFamily = "auto bool break case catch char class const constexpr continue default delete do double else enum explicit extern false final float for friend goto if inline int long mutable namespace new noexcept nullptr operator override private protected public register return short signed sizeof static static_cast struct switch template this throw true try typedef typename union unsigned using virtual void volatile while NULL include define ifdef ifndef endif pragma";

// languages are the marks of each language by its files' extensions, or by the whole name of a file that has none:
// comments and strings, the sources of regular expressions, skips, what looks like either and is neither, and keywords,
// told apart by case unless isCaseless.
const go = { comments: slashes, strings: [double, raw, rune], keywords: words("any bool break byte case chan complex64 complex128 const continue default defer else error fallthrough false float32 float64 for func go goto if import int int8 int16 int32 int64 interface iota map nil package range return rune select string struct switch true type uint uint8 uint16 uint32 uint64 uintptr var") };
const javascript = { comments: slashes, strings: [double, single, template], skips: pattern, keywords: words(script) };
const typescript = { ...javascript, keywords: words(script + " abstract any boolean declare enum implements interface keyof namespace never number private protected public readonly string type unknown") };
const c = { comments: slashes, strings: [double, rune], keywords: words(cFamily) };
const java = { comments: slashes, strings: [tripled, double, rune], keywords: words("abstract assert boolean break byte case catch char class const continue default do double else enum extends false final finally float for if implements import instanceof int interface long native new null package permits private protected public record return sealed short static super switch synchronized this throw throws transient true try var void volatile while yield") };
const shell = { comments: hash, strings: [double, wordStart + single], keywords: words("break case continue do done elif else esac exit export fi for function if in local readonly return set shift then trap unset until while") };
const yaml = { comments: hash, strings: [wordStart + double, wordStart + single], keywords: words("true false null yes no on off") };
const markup = { comments: String.raw`<!--[\s\S]*?(?:-->|$)`, strings: [String.raw`(?<==)"[^"]*"`, String.raw`(?<==)'[^']*'`], keywords: null, tags: String.raw`<\/?[A-Za-z][\w:.-]*|\/?>` };
const css = { comments: block, strings: [double, single], keywords: words("important media supports import keyframes layer container font-face from to var calc and not or only screen print") };
const languages = {
  go, js: javascript, mjs: javascript, cjs: javascript, jsx: javascript, ts: typescript, tsx: typescript, c, h: c, cc: c, cpp: c, hpp: c, java,
  cs: { ...java, keywords: words("abstract as async await base bool break byte case catch char class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach get if implicit in init int interface internal is lock long namespace new null object operator out override params private protected public readonly record ref return sbyte sealed set short sizeof static string struct switch this throw true try typeof uint ulong using var virtual void volatile when where while yield") },
  kt: { ...java, keywords: words("abstract as break by catch class companion const constructor continue data do else enum false final finally for fun get if import in init inline interface internal is lateinit null object open operator override package private protected public return sealed set super suspend this throw true try typealias val var when where while") },
  swift: { comments: slashes, strings: [tripled, double], keywords: words("any as async await break case catch class continue default defer deinit do else enum extension fallthrough false fileprivate for func guard if import in init inout internal is lazy let nil open operator private protocol public repeat rethrows return self Self some static struct subscript super switch throw throws true try typealias var weak where while") },
  rs: { comments: slashes, strings: [double, rune], keywords: words("as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while bool char f32 f64 i8 i16 i32 i64 i128 isize str u8 u16 u32 u64 u128 usize") },
  proto: { comments: slashes, strings: [double, single], keywords: words("bool bytes double enum extend extensions false fixed32 fixed64 float import int32 int64 map message oneof option optional package public repeated required reserved returns rpc service sint32 sint64 stream string syntax to true uint32 uint64 weak") },
  php: { comments: slashes + "|" + hash, strings: [double, single], keywords: words("abstract and array as break case catch class const continue declare default do echo else elseif enum extends false final finally fn for foreach function global if implements include instanceof interface match namespace new null or private protected public readonly require return static switch this throw trait true try use var while yield") },
  py: { comments: hash, strings: [tripled, double, single], keywords: words("and as assert async await break case class continue def del elif else except False finally for from global if import in is lambda match None nonlocal not or pass raise return self True try while with yield") },
  rb: { comments: hash, strings: [double, single], keywords: words("alias and begin break case class def do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require private") },
  lua: { comments: String.raw`--\[\[[\s\S]*?(?:\]\]|$)|` + dashes, strings: [double, single], keywords: words("and break do else elseif end false for function goto if in local nil not or repeat return then true until while") },
  sh: shell, bash: shell, zsh: shell, yaml, yml: yaml,
  toml: { comments: hash, strings: [tripled, double, single], keywords: words("true false") },
  tf: { comments: slashes + "|" + hash, strings: [double], keywords: words("check data dynamic false for for_each if import in lifecycle locals module moved null output provider removed resource terraform true variable") },
  graphql: { comments: hash, strings: [tripled, double], keywords: words("directive enum extend false fragment implements input interface mutation null on query schema scalar subscription true type union") },
  json: { comments: null, strings: [double], keywords: words("true false null") },
  sql: { comments: dashes + "|" + block, strings: [String.raw`'(?:[^']|'')*'`], isCaseless: true, keywords: words("add after all alter and any array as asc before begin between bigint boolean by cascade case cast check column commit conflict constraint create cross current default delete desc distinct do drop each else end except exists false for foreign from full function grant group having if ilike in index inner insert integer intersect into is join key language lateral left like limit not null numeric of offset on only or order outer over partition policy primary procedure references replace restrict return returning returns revoke right role row rows schema security select sequence set table temporary text then timestamptz to transaction trigger true truncate type union unique update using uuid values view when where window with") },
  css, scss: { ...css, comments: slashes }, html: markup, xml: markup, svg: markup,
  dockerfile: { comments: hash, strings: [double, single], isCaseless: true, keywords: words("add arg as cmd copy entrypoint env expose from healthcheck label onbuild run shell stopsignal user volume workdir") },
  makefile: { comments: hash, strings: [], keywords: words("define else endef endif export ifdef ifeq ifndef ifneq include override unexport") },
};

// languageOf is the marks of the file called name, or nothing for one whose language isn't here.
function languageOf(name) {
  const lower = name.toLowerCase(), own = (key) => (Object.hasOwn(languages, key) ? languages[key] : undefined);
  return own(lower) ?? (lower.includes(".") ? own(lower.split(".").pop()) : undefined);
}

// marksOf is the regular expression of what language's marks set apart from its plain words, whose groups are kinds.
const marksOf = ({ comments, strings, skips, tags }) => new RegExp([[comments, "comment"], [strings.join("|"), "string"], [[skips, ...unclosed(strings)].filter(Boolean).join("|"), "skip"], [tags, "tag"], [String.raw`[A-Za-z_$][\w$]*`, "word"]]
  .filter(([source]) => source).map(([source, kind]) => `(?<${kind}>${source})`).join("|"), "g");

// colouredLines are the lines of text, that of a file called name, as codeLines takes them: each its words, or, where some
// of them are a comment, a string or a keyword, its parts, words or { text, kind }.
export function colouredLines(name, text) {
  const language = text.length <= maxLength ? languageOf(name) : undefined;
  if (!language) return text.split("\n");
  const isKeyword = (word) => Boolean(language.keywords?.has(language.isCaseless ? word.toLowerCase() : word));
  const kindOf = ({ comment, string, tag, word }) => (comment !== undefined ? "comment" : string !== undefined ? "string" : tag !== undefined || (word !== undefined && isKeyword(word)) ? "keyword" : null);
  const lines = [[]];
  // add puts words at the end of the last line, and starts a line at each break in them.
  const add = (words, kind) => words.split("\n").forEach((part, i) => {
    if (i) lines.push([]);
    if (part) lines.at(-1).push(kind ? { text: part, kind } : part);
  });
  let from = 0; // where the plain words that aren't added yet start
  for (const found of text.matchAll(marksOf(language))) {
    const kind = kindOf(found.groups);
    if (!kind) continue;
    add(text.slice(from, found.index), null);
    add(found[0], kind);
    from = found.index + found[0].length;
  }
  add(text.slice(from), null);
  return lines.map((parts) => (parts.some((part) => part.kind) ? parts : parts.join("")));
}
