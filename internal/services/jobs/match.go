package jobs

import (
	"slices"
	"strings"
	"time"
	"unicode/utf8"
)

// Matches reports whether the job's triggers fire for e. A schedule's slots are the controller's to match (DueSlot):
// a schedule event matches the job it names, when the job has a schedule. An event on a merge queue's candidate
// matches by the queued branch's name.
func (j Job) Matches(e Event) bool {
	on := j.On
	branch, isBranch := strings.CutPrefix(e.Ref, "refs/heads/")
	if e.Candidate != nil {
		branch = e.Candidate.Branch
	}
	switch e.Kind {
	case EventPush:
		return on.Push != nil && isBranch && MatchList(on.Push.Branches, branch)
	case EventTag:
		tag, isTag := strings.CutPrefix(e.Ref, "refs/tags/")
		return on.Tag != nil && isTag && MatchList(on.Tag.Tags, tag)
	case EventAnnotation:
		return on.Annotation != nil && isBranch && e.Name != j.Name && slices.Contains(on.Annotation.Names, e.Name) &&
			slices.Contains(on.Annotation.Statuses, e.State) && MatchList(on.Annotation.Branches, branch)
	case EventReview:
		return on.Review != nil && isBranch && slices.Contains(on.Review.States, e.State) && MatchList(on.Review.Branches, branch)
	case EventPosted:
		return on.Event != nil && slices.Contains(on.Event.Names, e.Name)
	case EventSchedule:
		return len(on.Schedule) > 0 && e.Name == j.Name
	case EventManual:
		return on.Manual != nil && e.Name == j.Name && isBranch
	}
	return false
}

// SkipsChange reports whether the job, whose triggers fire for a push, has nothing to run on it: its push trigger names
// paths, and the change touches none of them. Nil paths, a change whose files aren't known, skip no job.
func (j Job) SkipsChange(paths []string) bool {
	if j.On.Push == nil || len(j.On.Push.Paths) == 0 || paths == nil {
		return false
	}
	return !slices.ContainsFunc(paths, func(path string) bool { return MatchList(j.On.Push.Paths, path) })
}

// Follows reports whether the job has a trigger for events of kind at all, whatever they say: a change that may
// trigger it asks first, so that one no job follows needn't take the repository's run queue.
func (j Job) Follows(kind EventKind) bool {
	on := j.On
	switch kind {
	case EventPush:
		return on.Push != nil
	case EventTag:
		return on.Tag != nil
	case EventAnnotation:
		return on.Annotation != nil
	case EventReview:
		return on.Review != nil
	case EventPosted:
		return on.Event != nil
	case EventSchedule:
		return len(on.Schedule) > 0
	case EventManual:
		return on.Manual != nil
	}
	return false
}

// DueSlot is the latest minute within late of now, now included, that one of the job's schedules fires at, and true;
// false when none fires then. A controller that queues each slot once, on a pass at least every late, so misses none,
// and one that was down longer skips the slots it missed.
func (j Job) DueSlot(now time.Time, late time.Duration) (time.Time, bool) {
	var due time.Time
	for _, s := range j.On.Schedule {
		c, err := ParseCron(s.Cron)
		if err != nil {
			continue // the file's parser refused it already; a definition kept from before then fires never
		}
		// Next skips the minute its time falls in: from a nanosecond earlier, a slot exactly late ago counts.
		for slot := c.Next(now.Add(-late - time.Nanosecond)); !slot.IsZero() && !slot.After(now); slot = c.Next(slot) {
			if slot.After(due) {
				due = slot
			}
		}
	}
	return due, !due.IsZero()
}

// MatchList reports whether a branch's or a tag's name, or a file's path, matches a list of patterns, as every list of
// them in /cobranch.yaml and the reviewers read: a pattern that starts with ! excludes the names the rest of it
// matches, and every other pattern takes them in. A name matches when a pattern takes it in and none excludes it; a
// list of exclusions alone, an empty one included, starts from every name. So ["**", "!main"] and ["!main"] both match
// every branch but main.
func MatchList(patterns []string, name string) bool {
	excludesOnly, included := true, false
	for _, p := range patterns {
		if excluded, ok := strings.CutPrefix(p, "!"); ok {
			if Match(excluded, name) {
				return false
			}
			continue
		}
		excludesOnly = false
		included = included || Match(p, name)
	}
	return included || excludesOnly
}

// Match reports whether a branch's or a tag's name, or a file's path, matches pattern: * matches any characters
// but /, ** any at all, ? one character but /, and every other character itself. So release/* matches release/1.0 but not release/1.0/rc,
// which release/** matches.
func Match(pattern, name string) bool {
	for len(pattern) > 0 {
		switch {
		case pattern[0] == '*':
			return matchStars(pattern, name)
		case len(name) == 0, pattern[0] == '?' && name[0] == '/', pattern[0] != '?' && pattern[0] != name[0]:
			return false
		}
		size := 1
		if pattern[0] == '?' {
			_, size = utf8.DecodeRuneInString(name)
		}
		pattern, name = pattern[1:], name[size:]
	}
	return len(name) == 0
}

// matchStars reports whether name matches pattern, which starts with * or **. It reads the pattern once, keeping every
// place in name that what it has read may end at, so its time grows with the two lengths alone: trying each length of
// each star in turn would multiply the time with every star.
func matchStars(pattern, name string) bool {
	ends := make([]bool, len(name)+1)
	ends[0] = true
	for len(pattern) > 0 && slices.Contains(ends, true) {
		if pattern[0] != '*' {
			stepEnds(ends, pattern[0], name)
			pattern = pattern[1:]
			continue
		}
		deep := strings.HasPrefix(pattern, "**")
		pattern = strings.TrimLeft(pattern, "*")
		for i := range len(name) {
			ends[i+1] = ends[i+1] || ends[i] && (deep || name[i] != '/')
		}
	}
	return ends[len(name)]
}

// stepEnds moves each of ends, places in name, past the one character that char, of a pattern, matches there, and drops
// those where it matches none. It goes from the last, so that none moves twice.
func stepEnds(ends []bool, char byte, name string) {
	for i := len(name); i >= 0; i-- {
		isEnd := ends[i]
		ends[i] = false
		switch {
		case !isEnd || i == len(name):
		case char == '?' && name[i] != '/':
			_, size := utf8.DecodeRuneInString(name[i:])
			ends[i+size] = true
		case char != '?' && char == name[i]:
			ends[i+1] = true
		}
	}
}
