package server

import (
	"encoding/json"
	"errors"
	"fmt"
	"strings"

	"klean/backend/internal/config"
	"klean/backend/internal/store"
	"klean/backend/internal/tools"
)

// create_skill and edit_skill propose a change to the user's skills. The
// call waits, like ask_user, until the user approves or rejects it; only an
// approved change is saved, as a new version the user can go back from.

// skillText is the part of a skill a version records.
type skillText struct {
	Name         string `json:"name"`
	Description  string `json:"description"`
	Instructions string `json:"instructions"`
}

func textOf(sk store.Skill) skillText {
	return skillText{Name: sk.Name, Description: sk.Description, Instructions: sk.Instructions}
}

func (st skillText) applyTo(sk *store.Skill) {
	sk.Name, sk.Description, sk.Instructions = st.Name, st.Description, st.Instructions
}

// skillChange is the result of a create_skill or edit_skill call: the change
// it proposes and, once the user has decided, what became of it.
type skillChange struct {
	// SkillID is the skill being changed, or the one created once approved.
	SkillID string `json:"skillId,omitempty"`
	// Before is the skill as it was when the change was proposed; nil for a new skill.
	Before   *skillText `json:"before,omitempty"`
	After    skillText  `json:"after"`
	Decision string     `json:"decision,omitempty"`
	// Version is the version an approved change saved.
	Version int `json:"version,omitempty"`
}

// skillChangeOutputs tell the model what the user decided; the verb is the skill's name.
var skillChangeOutputs = map[string]string{
	config.SkillChangeApproved: "The user approved the change. The skill %s is saved and can be loaded with use_skill.",
	config.SkillChangeRejected: "The user rejected the change to %s, so nothing was saved. Don't propose it again unless they ask.",
	config.SkillChangeSkipped:  "The user sent a new message instead of approving the change to %s, so nothing was saved.",
}

func (t *turn) createSkill(raw json.RawMessage) (outcome, error) {
	var args struct{ Name, Description, Instructions string }
	if err := parseArgs(raw, &args); err != nil {
		return outcome{}, err
	}
	after := skillText{Name: strings.TrimSpace(args.Name), Description: strings.TrimSpace(args.Description),
		Instructions: args.Instructions}
	sk := store.Skill{}
	after.applyTo(&sk)
	if err := t.s.validSkill(sk); err != nil {
		return outcome{}, err
	}
	return t.proposeSkill(skillChange{After: after})
}

// editSkill proposes a change to an enabled skill: edits to its instructions,
// a new description, a new name, or any of these together.
func (t *turn) editSkill(raw json.RawMessage) (outcome, error) {
	var args struct {
		Name        string
		Edits       []tools.Edit
		Description *string
		NewName     *string `json:"new_name"`
	}
	if err := parseArgs(raw, &args); err != nil {
		return outcome{}, err
	}
	cur, err := t.enabledSkill(args.Name)
	if err != nil {
		return outcome{}, err
	}
	next := *cur
	if len(args.Edits) > 0 {
		if next.Instructions, err = tools.ApplyEdits(cur.Instructions, args.Edits); err != nil {
			// The model may not have loaded the skill; hand it the real thing.
			return outcome{}, &toolFailure{msg: failureMessage(err), detail: "The current instructions are:\n" + cur.Instructions}
		}
	}
	if args.Description != nil {
		next.Description = strings.TrimSpace(*args.Description)
	}
	if args.NewName != nil {
		next.Name = strings.TrimSpace(*args.NewName)
	}
	if next.SameText(*cur) {
		return outcome{}, failTool("The change would leave %s as it is. Give edits, a description or a new name.", cur.Name)
	}
	if err := t.s.validSkill(next); err != nil {
		return outcome{}, err
	}
	before := textOf(*cur)
	return t.proposeSkill(skillChange{SkillID: cur.ID, Before: &before, After: textOf(next)})
}

// enabledSkill is the enabled skill with that name, as it is now.
func (t *turn) enabledSkill(name string) (*store.Skill, error) {
	name = strings.TrimSpace(name)
	for _, sk := range t.skills {
		if strings.EqualFold(sk.Name, name) {
			cur, err := t.s.db.GetSkill(sk.ID)
			if err != nil || cur != nil {
				return cur, err
			}
		}
	}
	return nil, t.unknownSkill(name)
}

func (t *turn) unknownSkill(name string) error {
	enabled := make([]string, len(t.skills))
	for i, sk := range t.skills {
		enabled[i] = sk.Name
	}
	if len(enabled) == 0 {
		return failTool("There is no enabled skill called %q, and no skill is enabled.", name)
	}
	return failTool("There is no enabled skill called %q. The enabled skills are: %s.", name, strings.Join(enabled, ", "))
}

// proposeSkill leaves the call waiting for the user, with the change as its result.
func (t *turn) proposeSkill(ch skillChange) (outcome, error) {
	if err := t.await(); err != nil {
		return outcome{}, err
	}
	return outcome{result: ch, pending: true}, nil
}

// validSkill checks sk against the rules and the other skills, as a failure
// the model is told about.
func (s *Server) validSkill(sk store.Skill) error {
	existing, err := s.db.ListSkills()
	if err != nil {
		return err
	}
	err = checkSkill(sk, existing)
	if he := (*httpError)(nil); errors.As(err, &he) {
		return failTool("%s", he.msg)
	}
	return err
}

// decideSkillChange closes a waiting create_skill or edit_skill call with the
// user's decision, saving the change when it was approved. A change that can
// no longer be saved closes the call as an error the model is told about.
func (s *Server) decideSkillChange(p *store.Part, approved bool) error {
	if !approved {
		return closeSkillChange(p, config.SkillChangeRejected, nil)
	}
	saved, err := s.applySkillChange(p)
	if tf := (*toolFailure)(nil); errors.As(err, &tf) {
		p.Status, p.Error = store.StatusError, tf.msg
		p.Output = "Error: The user approved the change, but it couldn't be saved: " + tf.msg
		return nil
	}
	if err != nil {
		return err
	}
	return closeSkillChange(p, config.SkillChangeApproved, saved)
}

// applySkillChange saves the change a call proposed. A skill that was changed
// or deleted since then is left alone.
func (s *Server) applySkillChange(p *store.Part) (*store.Skill, error) {
	var ch skillChange
	if err := json.Unmarshal(p.Result, &ch); err != nil {
		return nil, err
	}
	if ch.Before == nil {
		sk := store.Skill{Enabled: true}
		ch.After.applyTo(&sk)
		if err := s.validSkill(sk); err != nil {
			return nil, err
		}
		return s.db.CreateSkill(sk, config.SkillSourceAssistant)
	}
	cur, err := s.db.GetSkill(ch.SkillID)
	if err != nil {
		return nil, err
	}
	if cur == nil || textOf(*cur) != *ch.Before {
		return nil, failTool("The skill was changed or deleted after this was proposed.")
	}
	ch.After.applyTo(cur)
	if err := s.validSkill(*cur); err != nil {
		return nil, err
	}
	return cur, s.db.SaveSkill(cur, config.SkillSourceAssistant)
}

// closeSkillChange marks a waiting skill change done with the decision, and
// the skill an approval saved.
func closeSkillChange(p *store.Part, decision string, saved *store.Skill) error {
	var ch skillChange
	if err := json.Unmarshal(p.Result, &ch); err != nil {
		return err
	}
	ch.Decision = decision
	if saved != nil {
		ch.SkillID, ch.Version = saved.ID, saved.Version
	}
	name := ch.After.Name
	if saved == nil && ch.Before != nil {
		name = ch.Before.Name // nothing was saved: the skill keeps its name
	}
	p.Status = store.StatusDone
	p.Result, _ = json.Marshal(ch)
	p.Output = fmt.Sprintf(skillChangeOutputs[decision], name)
	return nil
}
