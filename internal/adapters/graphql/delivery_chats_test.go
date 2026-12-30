package graphql

import (
	"testing"

	"cobranch.dev/internal/services/auth"
)

func TestDeliveryChats(t *testing.T) {
	const target = `repositoryID: "{repo}", number: 1`
	f := newOrgFixture()
	f.store.Grant(f.max.User.ID, auth.RoleDeveloper, auth.ScopeRepository, f.website.ID)
	var ids chatIDs
	for _, s := range []chatStep{
		{name: "a Developer starts a thread", viewer: maxim,
			document: `mutation { startDeliveryChatThread(` + target + `, input: {body: "Is it stuck?"}) { id startedBy { displayName } messages { answeredMessageID } } }`,
			want:     []string{`"startedBy":{"displayName":"Max"},"messages":[{"answeredMessageID":null}]`}},
		{name: "an Owner replies", viewer: olivia,
			document: `mutation { postDeliveryChatMessage(` + target + `, threadID: "{thread}", input: {body: "Looking"}) { id threadID author { displayName } } }`,
			want:     []string{`"threadID":"{thread}","author":{"displayName":"Olivia"}`}},
		{name: "a Developer answers the reply", viewer: maxim,
			document: `mutation { postDeliveryChatMessage(` + target + `, threadID: "{thread}", input: {body: "Thanks", answeredMessageID: "{message}"}) { body answeredMessageID } }`,
			want:     []string{`"body":"Thanks","answeredMessageID":"{message}"`}},
		{name: "an answer to no message", viewer: maxim,
			document: `mutation { postDeliveryChatMessage(` + target + `, threadID: "{thread}", input: {body: "Thanks", answeredMessageID: "x"}) { body } }`,
			wantCode: badUserInput, wantReason: "message.not_found"},
		{name: "the Owner edits her reply", viewer: olivia,
			document: `mutation { editDeliveryChatMessage(` + target + `, threadID: "{thread}", messageID: "{message}", body: "Looking now", expectedVersion: 1) { body version } }`,
			want:     []string{`"body":"Looking now","version":2`}},
		{name: "a Developer may not delete it", viewer: maxim,
			document: `mutation { deleteDeliveryChatMessage(` + target + `, threadID: "{thread}", messageID: "{message}") }`, wantCode: forbidden},
		{name: "the Owner deletes it", viewer: olivia,
			document: `mutation { deleteDeliveryChatMessage(` + target + `, threadID: "{thread}", messageID: "{message}") }`, want: []string{`{"data":{"deleteDeliveryChatMessage":true}}`}},
		{name: "no such delivery", viewer: maxim,
			document: `mutation { startDeliveryChatThread(repositoryID: "{repo}", number: 2, input: {body: "Hi"}) { id } }`, wantCode: notFound, wantReason: "delivery.not_found"},
	} {
		s.run(t, f, &ids)
	}
}
