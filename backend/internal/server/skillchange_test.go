package server_test

import (
	"strings"
	"testing"
)

type skillVersion struct {
	Version                         int
	Name, Description, Instructions string
	Source                          string
}

type versionedSkill struct {
	skill
	Version int `json:"version"`
}

// pendingPart is the last part of the reply that ends the events, which must be waiting.
func pendingPart(t *testing.T, ev []event) part {
	t.Helper()
	parts := as[[]part](t, ev[len(ev)-1].data["message"].(map[string]any)["parts"])
	p := parts[len(parts)-1]
	if p.Status != "pending" {
		t.Fatalf("not waiting: %+v", p)
	}
	return p
}

// decide approves or rejects a waiting skill change and returns the closed part.
func (e *toolEnv) decide(callID string, approved bool) part {
	e.t.Helper()
	ev := e.say("", map[string]any{"answer": map[string]any{"callId": callID, "approved": approved}})
	if got := names(ev); got != "answered,token,done" {
		e.t.Fatalf("decision events: %s", got)
	}
	return as[part](e.t, ev[0].data["part"])
}

func (e *toolEnv) skills() []versionedSkill {
	e.t.Helper()
	var list []versionedSkill
	e.do("GET", "/skills", nil, &list)
	return list
}

func lastOutput(t *testing.T, e *toolEnv) string {
	t.Helper()
	last, _ := e.fake.Last()
	items := last["input"].([]any)
	out, _ := items[len(items)-1].(map[string]any)["output"].(string)
	return out
}

func TestCreateSkillWaitsForApproval(t *testing.T) {
	e := setupTools(t)
	ev := e.say("/newskill weekly-report", nil)
	p := pendingPart(t, ev)
	after := p.Result["after"].(map[string]any)
	if p.Name != "create_skill" || after["name"] != "weekly-report" || p.Result["before"] != nil {
		t.Fatalf("proposal: %+v", p)
	}
	if n := len(e.fake.Requests()); n != 1 || len(e.skills()) != 0 {
		t.Fatalf("saved or went on before approval: %d requests, %d skills", n, len(e.skills()))
	}

	closed := e.decide(p.ID, true)
	if closed.Status != "done" || closed.Result["decision"] != "approved" || closed.Result["version"] != 1.0 {
		t.Fatalf("approved: %+v", closed)
	}
	list := e.skills()
	if len(list) != 1 || list[0].Name != "weekly-report" || !list[0].Enabled || list[0].Version != 1 || closed.Result["skillId"] != list[0].ID {
		t.Fatalf("skills: %+v", list)
	}
	if out := lastOutput(t, e); !strings.Contains(out, "approved") {
		t.Fatalf("output sent to the model: %q", out)
	}
	var versions []skillVersion
	if e.do("GET", "/skills/"+list[0].ID+"/versions", nil, &versions); len(versions) != 1 || versions[0].Source != "assistant" {
		t.Fatalf("versions: %+v", versions)
	}

	// A name that is taken is an error the model is told about at once.
	ev = e.say("/newskill weekly-report", nil)
	if end := as[part](t, find(ev, "tool_end").data["part"]); end.Status != "error" || !strings.Contains(end.Error, "already exists") {
		t.Fatalf("taken name: %+v", end)
	}
}

func TestEditSkillDecisions(t *testing.T) {
	e := setupTools(t)
	var tone skill
	e.do("POST", "/skills", map[string]any{"name": "tone", "description": "How to write.", "instructions": "Be warm."}, &tone)
	propose := func(change string) part {
		t.Helper()
		return pendingPart(t, e.say("/editskill tone "+change, nil))
	}
	const brief = "warm. => warm and brief."

	p := propose(brief)
	if p.Result["skillId"] != tone.ID || p.Result["before"].(map[string]any)["instructions"] != "Be warm." ||
		p.Result["after"].(map[string]any)["instructions"] != "Be warm and brief." {
		t.Fatalf("proposal: %+v", p)
	}
	// Rejected: nothing changes.
	if closed := e.decide(p.ID, false); closed.Result["decision"] != "rejected" {
		t.Fatalf("rejected: %+v", closed)
	}
	if out := lastOutput(t, e); !strings.Contains(out, "rejected") || e.skills()[0].Instructions != "Be warm." {
		t.Fatalf("after rejecting: %q %+v", out, e.skills())
	}

	// Skipped by sending a message: nothing changes, and the model is told.
	p = propose(brief)
	e.say("never mind", nil)
	if got := e.chat().Messages; got[len(got)-3].Parts[1].Result["decision"] != "skipped" || e.skills()[0].Instructions != "Be warm." {
		t.Fatalf("skipped: %+v", got[len(got)-3].Parts[1])
	}

	// Approved: a new version, saved by the assistant.
	p = propose(brief)
	if closed := e.decide(p.ID, true); closed.Result["decision"] != "approved" || closed.Result["version"] != 2.0 {
		t.Fatalf("approved: %+v", closed)
	}
	if s := e.skills()[0]; s.Instructions != "Be warm and brief." || s.Version != 2 {
		t.Fatalf("saved: %+v", s)
	}

	// Changed by the user in between: approving saves nothing.
	p = propose("brief. => brief!")
	e.do("PATCH", "/skills/"+tone.ID, map[string]any{"instructions": "Be warm and brief. Sign off."}, nil)
	if closed := e.decide(p.ID, true); closed.Status != "error" || !strings.Contains(closed.Error, "changed or deleted") {
		t.Fatalf("stale: %+v", closed)
	}
	if s := e.skills()[0]; s.Instructions != "Be warm and brief. Sign off." || s.Version != 3 {
		t.Fatalf("after a stale approval: %+v", s)
	}

	// An edit that doesn't match is an error that hands the model the real instructions.
	ev := e.say("/editskill tone nothing-like-this => x", nil)
	if end := as[part](t, find(ev, "tool_end").data["part"]); end.Status != "error" || !strings.Contains(lastOutput(t, e), "Sign off.") {
		t.Fatalf("bad edit: %+v %q", end, lastOutput(t, e))
	}
}

func TestSkillToolsGroup(t *testing.T) {
	e := setupTools(t)
	e.say("hello", map[string]any{"tools": []string{"web"}})
	last, _ := e.fake.Last()
	for _, d := range last["tools"].([]any) {
		if name := d.(map[string]any)["name"]; name == "create_skill" || name == "edit_skill" {
			t.Fatalf("%s offered with the skills group off", name)
		}
	}
	ev := e.say("/newskill x", map[string]any{"tools": []string{"skills"}})
	if pendingPart(t, ev).Name != "create_skill" {
		t.Fatal("create_skill not called with the skills group on")
	}
}

func TestSkillVersionsAndRestore(t *testing.T) {
	e := setup(t)
	var tone, other versionedSkill
	e.do("POST", "/skills", map[string]any{"name": "tone", "description": "d", "instructions": "one"}, &tone)
	e.do("POST", "/skills", map[string]any{"name": "other", "description": "d", "instructions": "x"}, &other)
	// Switching a skill off and on makes no version.
	e.do("PATCH", "/skills/"+tone.ID, map[string]any{"enabled": false}, nil)
	var patched versionedSkill
	if e.do("PATCH", "/skills/"+tone.ID, map[string]any{"instructions": "two"}, &patched); patched.Version != 2 || patched.Enabled {
		t.Fatalf("patched: %+v", patched)
	}

	var restored versionedSkill
	if code := e.do("POST", "/skills/"+tone.ID+"/versions/1/restore", nil, &restored); code != 200 ||
		restored.Instructions != "one" || restored.Version != 3 || restored.Enabled {
		t.Fatalf("restore: %d %+v", code, restored)
	}
	var versions []skillVersion
	e.do("GET", "/skills/"+tone.ID+"/versions", nil, &versions)
	if len(versions) != 3 || versions[0].Version != 3 || versions[0].Instructions != "one" || versions[1].Instructions != "two" || versions[2].Source != "user" {
		t.Fatalf("versions: %+v", versions)
	}

	// A version whose name another skill has taken since can't come back.
	e.do("PATCH", "/skills/"+tone.ID, map[string]any{"name": "tone-2"}, nil)
	e.do("PATCH", "/skills/"+other.ID, map[string]any{"name": "tone"}, nil)
	if code := e.do("POST", "/skills/"+tone.ID+"/versions/1/restore", nil, nil); code != 422 {
		t.Fatalf("restore onto a taken name: %d", code)
	}
	for path, want := range map[string]int{
		"/skills/" + tone.ID + "/versions/9/restore": 404,
		"/skills/" + tone.ID + "/versions/x/restore": 404,
		"/skills/missing/versions/1/restore":         404,
	} {
		if code := e.do("POST", path, nil, nil); code != want {
			t.Errorf("%s: %d", path, code)
		}
	}
	if code := e.do("GET", "/skills/missing/versions", nil, nil); code != 404 {
		t.Fatalf("versions of a missing skill: %d", code)
	}
}
