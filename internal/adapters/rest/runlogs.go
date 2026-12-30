package rest

import (
	"bytes"
	"context"
	"fmt"
	"net/http"
	"strings"
	"time"

	"cobranch.dev/internal/adapters/rest/jobsapi"
	"cobranch.dev/internal/services/code"
	"cobranch.dev/internal/services/jobs"
)

// GetRunLogs answers one of the repository's runs' logs, each as UTF-8 text held to the lines the query asks for.
func (a api) GetRunLogs(ctx context.Context, req jobsapi.GetRunLogsRequestObject) (jobsapi.GetRunLogsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	lines, err := code.NewLineRange(req.Params.FromLine, req.Params.LineCount)
	if err != nil {
		return nil, fail(err, "run")
	}
	logs, err := a.code.RunLogs(ctx, v, repo.ID, req.Number, lines)
	if err != nil {
		return nil, fail(err, "run")
	}
	out := jobsapi.GetRunLogs200JSONResponse{Logs: make([]jobsapi.RunLog, 0, len(logs))}
	for _, l := range logs {
		var times *[]time.Time
		if l.Times != nil {
			times = &l.Times
		}
		out.Logs = append(out.Logs, jobsapi.RunLog{Container: l.Container, Text: strings.ToValidUTF8(string(l.Text), "�"), Times: times, Live: l.Live})
	}
	return out, nil
}

// GetRunSteps answers one of the repository's runs' steps, in the order they run.
func (a api) GetRunSteps(ctx context.Context, req jobsapi.GetRunStepsRequestObject) (jobsapi.GetRunStepsResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	steps, err := a.code.RunSteps(ctx, v, repo.ID, req.Number)
	if err != nil {
		return nil, fail(err, "run")
	}
	return jobsapi.GetRunSteps200JSONResponse{Steps: mapAll(steps, runStep)}, nil
}

// runStep is a run's step as the API shows it.
func runStep(s jobs.Step) jobsapi.RunStep {
	return jobsapi.RunStep{Name: s.Name, State: jobsapi.RunStepState(s.State), ExitCode: s.ExitCode, Reason: s.Reason, StartedAt: utc(s.StartedAt), EndedAt: utc(s.EndedAt)}
}

// GetRunLog answers one of a run's containers' logs as UTF-8 text, as its content type says: bytes that aren't UTF-8
// read as U+FFFD, held to the lines the query asks for, as GetRunLogs has them.
func (a api) GetRunLog(ctx context.Context, req jobsapi.GetRunLogRequestObject) (jobsapi.GetRunLogResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	lines, err := code.NewLineRange(req.Params.FromLine, req.Params.LineCount)
	if err != nil {
		return nil, fail(err, "log")
	}
	l, err := a.code.RunLog(ctx, v, repo.ID, req.Number, req.Container, lines)
	if err != nil {
		return nil, fail(err, "log")
	}
	text := []byte(strings.ToValidUTF8(string(l.Text), "�"))
	return jobsapi.GetRunLog200TextplainCharsetUtf8Response{Body: bytes.NewReader(text), ContentLength: int64(len(text)),
		Headers: jobsapi.GetRunLog200ResponseHeaders{XContentTypeOptions: "nosniff"}}, nil
}

// GetRunLogStream streams one of the repository's runs while it runs, as server-sent events (code.FollowRunLog).
func (a api) GetRunLogStream(ctx context.Context, req jobsapi.GetRunLogStreamRequestObject) (jobsapi.GetRunLogStreamResponseObject, error) {
	v, repo, err := a.viewerAndRepo(ctx, req.Org, req.Repo)
	if err != nil {
		return nil, err
	}
	var lastEventID string
	if req.Params.LastEventID != nil {
		lastEventID = *req.Params.LastEventID
	}
	after, err := code.ParseLineCounts(lastEventID)
	if err != nil {
		return nil, refuse(http.StatusBadRequest, "cursor.invalid", "Send the ID of the last lines event the stream sent.")
	}
	streamCtx, closeStream, err := openStream(ctx, "log_stream.limit")
	if err != nil {
		return nil, err
	}
	events, err := a.code.FollowRunLog(streamCtx, v, repo.ID, req.Number, after)
	if err != nil {
		closeStream()
		return nil, fail(err, "run")
	}
	return runLogStream{eventStream{frames: eventFrames(streamCtx, events, runLogEvent), keepAlive: streamKeepAlive, close: closeStream}}, nil
}

// runLogStream answers a run's stream.
type runLogStream struct{ eventStream }

func (s runLogStream) VisitGetRunLogStreamResponse(w http.ResponseWriter) error { return s.write(w) }

// runLogEvent is one event of a run's stream as the API writes it: the run as getRun answers it, its steps as
// getRunSteps does, or a log's new lines, whose ID counts the lines sent of each log.
func runLogEvent(e code.RunLogEvent) (serverEvent, error) {
	switch e.Kind {
	case code.LogEventState, code.LogEventEnd:
		r, err := run(e.Run)
		return serverEvent{name: string(e.Kind), data: r}, err
	case code.LogEventSteps:
		return serverEvent{name: string(e.Kind), data: jobsapi.RunSteps{Steps: mapAll(e.Steps, runStep)}}, nil
	case code.LogEventLines:
		return serverEvent{name: string(e.Kind), id: e.Sent.String(), data: runLogLines(e.Lines)}, nil
	}
	return serverEvent{}, fmt.Errorf("a run's stream has no event %q", e.Kind)
}

// runLogLines are a log's new lines as the API shows them: their text as UTF-8, and their times in UTC.
func runLogLines(l code.LogLines) jobsapi.RunLogLines {
	out := jobsapi.RunLogLines{Container: l.Container, FromLine: l.FromLine, Lines: make([]string, 0, len(l.Lines)), Times: make([]time.Time, 0, len(l.Lines))}
	for _, line := range l.Lines {
		out.Lines = append(out.Lines, strings.ToValidUTF8(line.Text, "�"))
		out.Times = append(out.Times, line.At.UTC())
	}
	return out
}
