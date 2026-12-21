package store

import "database/sql"

// Skill is a set of instructions the user saved for the model to load when a
// task calls for it. The model is shown the name and description of the
// enabled ones, and asks for the instructions by name.
type Skill struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	Instructions string `json:"instructions"`
	Enabled      bool   `json:"enabled"`
	// Version goes up by one each time the name, description or
	// instructions change; each version is kept in its history.
	Version int `json:"version"`
}

// SameText reports whether two skills have the same name, description and
// instructions: what a version records.
func (s Skill) SameText(o Skill) bool {
	return s.Name == o.Name && s.Description == o.Description && s.Instructions == o.Instructions
}

// SkillVersion is a skill as it was saved once. Source is who saved it.
type SkillVersion struct {
	Version      int    `json:"version"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	Instructions string `json:"instructions"`
	Source       string `json:"source"`
	CreatedAt    int64  `json:"createdAt"`
}

const skillCols = "id, name, description, instructions, enabled, version"

// recordSkillVersion copies the current state of skills into their history.
// Its parameters are the version's source and time; the caller appends the
// WHERE that picks which skills.
const recordSkillVersion = `INSERT INTO skill_versions (skill_id, version, name, description, instructions, source, created_at)
	SELECT id, version, name, description, instructions, ?, ? FROM skills`

func scanSkill(row interface{ Scan(...any) error }) (*Skill, error) {
	var s Skill
	if err := row.Scan(&s.ID, &s.Name, &s.Description, &s.Instructions, &s.Enabled, &s.Version); err != nil {
		return nil, err
	}
	return &s, nil
}

// ListSkills orders by name. Never nil, so it encodes as [].
func (d *DB) ListSkills() ([]*Skill, error) {
	rows, err := d.sql.Query("SELECT " + skillCols + " FROM skills ORDER BY name")
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*Skill{}
	for rows.Next() {
		s, err := scanSkill(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, s)
	}
	return out, rows.Err()
}

// GetSkill returns nil, nil when there is no such skill.
func (d *DB) GetSkill(id string) (*Skill, error) {
	s, err := scanSkill(d.sql.QueryRow("SELECT "+skillCols+" FROM skills WHERE id = ?", id))
	if err == sql.ErrNoRows {
		return nil, nil
	}
	return s, err
}

// CreateSkill saves s as a new skill at version 1; its ID and Version are
// ignored. source says who made it.
func (d *DB) CreateSkill(s Skill, source string) (*Skill, error) {
	id := newID()
	err := d.writeSkill(id, source, true, "INSERT INTO skills ("+skillCols+", created_at) VALUES (?,?,?,?,?,1,?)",
		id, s.Name, s.Description, s.Instructions, s.Enabled, NowMs())
	if err != nil {
		return nil, err
	}
	return d.GetSkill(id)
}

// SaveSkill writes every field of an existing skill. When the name,
// description or instructions changed, the version goes up and the new
// version is recorded with source; s.Version is set to the skill's version.
func (d *DB) SaveSkill(s *Skill, source string) error {
	old, err := d.GetSkill(s.ID)
	if err != nil || old == nil {
		return err
	}
	changed := !old.SameText(*s)
	s.Version = old.Version
	if changed {
		s.Version++
	}
	return d.writeSkill(s.ID, source, changed,
		"UPDATE skills SET name = ?, description = ?, instructions = ?, enabled = ?, version = ? WHERE id = ?",
		s.Name, s.Description, s.Instructions, s.Enabled, s.Version, s.ID)
}

// writeSkill runs a statement that creates or changes the skill and, when
// record is set, adds the resulting version to its history.
func (d *DB) writeSkill(id, source string, record bool, query string, args ...any) error {
	tx, err := d.sql.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(query, args...); err != nil {
		return err
	}
	if record {
		if _, err := tx.Exec(recordSkillVersion+" WHERE id = ?", source, NowMs(), id); err != nil {
			return err
		}
	}
	return tx.Commit()
}

// SkillVersions lists every version of the skill, newest first. It is empty
// only when there is no such skill. Never nil, so it encodes as [].
func (d *DB) SkillVersions(id string) ([]*SkillVersion, error) {
	rows, err := d.sql.Query(`SELECT version, name, description, instructions, source, created_at
		FROM skill_versions WHERE skill_id = ? ORDER BY version DESC`, id)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []*SkillVersion{}
	for rows.Next() {
		var v SkillVersion
		if err := rows.Scan(&v.Version, &v.Name, &v.Description, &v.Instructions, &v.Source, &v.CreatedAt); err != nil {
			return nil, err
		}
		out = append(out, &v)
	}
	return out, rows.Err()
}

// DeleteSkill reports whether the skill existed. Its history goes with it.
func (d *DB) DeleteSkill(id string) (bool, error) {
	res, err := d.sql.Exec("DELETE FROM skills WHERE id = ?", id)
	if err != nil {
		return false, err
	}
	n, err := res.RowsAffected()
	return n > 0, err
}
