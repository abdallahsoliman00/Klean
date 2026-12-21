// Package tools defines the functions the model can call and implements the
// ones that reach the web. Artifacts and questions to the user are carried out
// by the server, which owns the database and the event stream.
package tools

import (
	"fmt"
	"strings"

	"klean/backend/internal/config"
	"klean/backend/internal/llm"
)

// Tool names, as the model sees them.
const (
	CreateArtifact = "create_artifact"
	CreateReport   = "create_report"
	UpdateArtifact = "update_artifact"
	EditArtifact   = "edit_artifact"
	AskUser        = "ask_user"
	WebSearch      = "web_search"
	FetchPage      = "fetch_page"
	RunCommand     = "run_command"
	ViewFile       = "view_file"
	CopyArtifact   = "copy_artifact"
	CreateSkill    = "create_skill"
	EditSkill      = "edit_skill"
	// UseSkill is offered whenever the user has enabled skills, whatever the groups.
	UseSkill = "use_skill"
)

// Groups are what the composer switches on and off.
const (
	GroupArtifacts = "artifacts"
	GroupAsk       = "ask"
	GroupWeb       = "web"
	GroupSandbox   = "sandbox"
	GroupSkills    = "skills"
)

// AllGroups is the default when a request doesn't say which groups it wants.
var AllGroups = []string{GroupArtifacts, GroupAsk, GroupWeb, GroupSandbox, GroupSkills}

// ArtifactKinds are the values create_artifact accepts for kind.
var ArtifactKinds = []string{"html", "svg", "markdown", "code"}

// KindReport is the kind of the artifacts create_report makes. It is not
// among ArtifactKinds, so a report is only ever made through its own tool.
const KindReport = "report"

func ValidGroup(g string) bool { return has(AllGroups, g) }

// IsWeb reports whether name is one of the tools that reach the web.
func IsWeb(name string) bool { return name == WebSearch || name == FetchPage }

// IsSkillChange reports whether name is one of the tools that propose a
// change to the user's skills, which waits for the user to approve it.
func IsSkillChange(name string) bool { return name == CreateSkill || name == EditSkill }

type obj = map[string]any

func str(desc string) obj { return obj{"type": "string", "description": desc} }

func object(required []string, props obj) obj {
	return obj{"type": "object", "properties": props, "required": required, "additionalProperties": false}
}

var defs = map[string][]llm.Tool{
	GroupArtifacts: {
		{
			Name: CreateArtifact,
			Description: "Create an artifact: a standalone piece of content shown to the user in a side panel next to the chat, " +
				"where they can preview, copy and download it. Use it for substantial, self-contained work the user will keep " +
				"or reuse: a web page, an SVG image, a document, or a complete source file. Do not use it for short snippets " +
				"or for ordinary answers. The result gives the artifact's id, which update_artifact needs.",
			Parameters: object([]string{"title", "kind", "content"}, obj{
				"title": str("Short name shown above the artifact. For code, use the file name (for example main.py)."),
				"kind": obj{"type": "string", "enum": ArtifactKinds, "description": "html: a complete HTML page, rendered in a preview " +
					"(inline its CSS and JavaScript). svg: one <svg> element, rendered as an image. markdown: a document. " +
					"code: a source file or other plain text, shown with syntax highlighting."},
				"language": str("For kind=code only: the language for highlighting, lower case (python, go, typescript, bash...)."),
				"content":  str("The full content of the artifact."),
			}),
		},
		{
			Name: CreateReport,
			Description: "Create a report: a formal, printable document the user reads as a rendered preview in the side panel " +
				"and downloads as a PDF. Use it whenever the user asks for a report, or for a similar document meant to be " +
				"printed or handed on (a brief, a proposal, a summary of findings). The user never sees the HTML, only the " +
				"rendered pages, and it is turned into the PDF as it is, so it must be complete and self-contained. " +
				"The result gives the report's id, which update_artifact needs to revise it.",
			Parameters: object([]string{"title", "content"}, obj{
				"title": str("The report's title, shown above the preview and used as the PDF's file name."),
				"content": str("A complete, self-contained HTML document laid out for A4 portrait print. " +
					"One readable column of body text; don't add page margins, they are added when the PDF is made. " +
					"All CSS inline in a <style> element or style attributes. No JavaScript. No external resources of any kind " +
					"(fonts, images, stylesheets): use system font stacks, inline SVG and data: URIs. " +
					"Put break-inside: avoid on figures, table rows and a heading together with its first paragraph, " +
					"and break-before: page where a new page should start. " +
					"Avoid position: fixed and sticky, viewport units (vw, vh) and animations."),
			}),
		},
		{
			Name: UpdateArtifact,
			Description: "Replace the whole content of an artifact or report created earlier in this chat. Send the complete " +
				"new content. Prefer edit_artifact for changes to part of it; use this only to rewrite most of it. " +
				"The artifact keeps its id and its version goes up by one.",
			Parameters: object([]string{"id", "content"}, obj{
				"id":      str("The id that create_artifact or create_report returned."),
				"content": str("The full new content, replacing the old."),
				"title":   str("A new title. Leave out to keep the current one."),
			}),
		},
		{
			Name: EditArtifact,
			Description: "Change part of an artifact or report created earlier in this chat by replacing exact passages, " +
				"without resending the rest. Each edit's old_text must be copied exactly from the current content " +
				"(whitespace and indentation included) and must appear only once in it; include a few surrounding lines " +
				"when needed to make it unique. Edits apply in order, each to the result of the one before, and if any " +
				"fails none are applied. All the edits together make one new version.",
			Parameters: object([]string{"id", "edits"}, obj{
				"id": str("The id that create_artifact or create_report returned."),
				"edits": obj{
					"type": "array", "minItems": 1,
					"description": "The replacements, applied in order.",
					"items": object([]string{"old_text", "new_text"}, obj{
						"old_text": str("A passage of the current content, exactly as it is, that occurs only once."),
						"new_text": str("The text that replaces it. Empty to delete the passage."),
					}),
				},
				"title": str("A new title. Leave out to keep the current one."),
			}),
		},
	},
	GroupAsk: {
		{
			Name: AskUser,
			Description: "Ask the user one question and wait for the answer. The question is shown with the options as buttons " +
				"and a free-text field, and your turn ends until they reply. Use it only when you cannot continue without a " +
				"decision that is the user's to make; otherwise make a reasonable choice and say what you chose.",
			Parameters: object([]string{"question"}, obj{
				"question": str("The question, in one or two sentences."),
				"options": obj{
					"type": "array", "maxItems": config.MaxAskOptions,
					"description": fmt.Sprintf("Up to %d suggested answers. Leave out for an open question.", config.MaxAskOptions),
					"items": object([]string{"label"}, obj{
						"label":       str("The answer, a few words."),
						"description": str("One line on what choosing it means."),
					}),
				},
				"multiple": obj{"type": "boolean", "description": "True if the user may pick more than one option."},
			}),
		},
	},
	GroupWeb: {
		{
			Name: WebSearch,
			Description: "Search the web. Returns the top results as title, URL and a short snippet. Use it for current events " +
				"and for facts you are unsure of. Snippets are brief; call fetch_page on a result to read it.",
			Parameters: object([]string{"query"}, obj{
				"query": str("The search query, as you would type it into a search engine."),
			}),
		},
		{
			Name: FetchPage,
			Description: "Download a public web page and return its readable text (truncated when long). " +
				"Only http and https URLs on the public internet work.",
			Parameters: object([]string{"url"}, obj{
				"url": str("The full URL, starting with http:// or https://."),
			}),
		},
	},
	GroupSandbox: {
		{
			Name: RunCommand,
			Description: "Runs a shell command (sh -c) in this chat's Linux sandbox, in " + config.WorkspaceDir + ", and " +
				"returns its exit code and output.\n\n" +
				"Use it to make or change files: Word, Excel, PowerPoint, PDF, charts, images, data. The sandbox is kept " +
				"between replies for as long as the chat exists.\n\n" +
				"- " + config.UploadsDir + "/ holds the files the user attached.\n" +
				"- Write every file the user should get to " + config.OutputsDir + "/. Each file there becomes an artifact " +
				"the user can open and download when the command ends, and writing the same path again later adds a new " +
				"version. Keep scratch files elsewhere in " + config.WorkspaceDir + ".\n" +
				"- It is Alpine Linux on aarch64. Python 3 has numpy, pandas, matplotlib, openpyxl, xlsxwriter, pypdf, " +
				"reportlab, python-docx, python-pptx, lxml and pillow; poppler-utils (pdftotext, pdftoppm) is installed. " +
				"`sudo apk add` and `pip install` add more; the network reaches the public internet, but not the " +
				"user's computer or network.\n" +
				"- Commands run as `user`, one after another; processes don't outlive their command.\n" +
				"- openpyxl saves formulas without their results. Klean computes them for its preview, and Excel does " +
				"when the file is opened.\n" +
				"- Before you finish a document, look at it with view_file and fix what looks wrong.",
			Parameters: object([]string{"command"}, obj{
				"command": str("The shell command. Use && to chain steps and heredocs to write files."),
				"timeout": obj{"type": "integer", "minimum": 1, "maximum": config.MaxCommandTimeout,
					"description": fmt.Sprintf("Seconds before the command is killed. Default %d.", config.DefaultCommandTimeout)},
			}),
		},
		{
			Name: ViewFile,
			Description: fmt.Sprintf("Shows you a file in the sandbox as images, to check how it looks: an image (PNG, "+
				"JPEG, GIF, WebP, SVG), or the pages of a PDF. Only you see them. At most %d pages a call. "+
				"For a Word, PowerPoint or Excel file, make a PDF of it first if you can, or check its content with a command.",
				config.MaxViewPages),
			Parameters: object([]string{"path"}, obj{
				"path": str("The file: an absolute path, or one relative to " + config.WorkspaceDir + "."),
				"pages": str(fmt.Sprintf(`For a PDF: one page ("2") or a range ("1-3"). Default: the first %d pages.`,
					config.MaxViewPages)),
			}),
		},
		{
			Name: CopyArtifact,
			Description: "Copies one of this chat's artifacts into the sandbox at " + config.ArtifactsDir + "/, so commands " +
				"can use it: a page, report, SVG, document or source file as its text, or a file as its bytes. Use it " +
				"instead of writing the content out yourself. Returns the path.",
			Parameters: object([]string{"id"}, obj{
				"id": str("The artifact's id."),
				"version": obj{"type": "integer", "minimum": 1,
					"description": "The version to copy. Default: the current one."},
			}),
		},
	},
	GroupSkills: {
		{
			Name: CreateSkill,
			Description: "Propose a new skill: instructions for a kind of task that you will load with use_skill in later " +
				"chats. The user sees the proposal and approves or rejects it; your turn ends until they do, and the " +
				"result says which. Write instructions that stand on their own, as a guide you would follow next time.",
			Parameters: object([]string{"name", "description", "instructions"}, obj{
				"name": str(fmt.Sprintf("Lowercase letters, digits and hyphens, at most %d characters (for example "+
					"weekly-report). Must not be the name of an existing skill.", config.SkillNameMaxChars)),
				"description": str("One or two sentences: what the skill does and when to use it. This is all you will " +
					"see of the skill until you load it."),
				"instructions": str("The skill's full instructions, in Markdown."),
			}),
		},
		{
			Name: EditSkill,
			Description: "Propose a change to one of the user's enabled skills. Load it with use_skill first, so you " +
				"know its current instructions. Replace exact passages of the instructions as edit_artifact does: each " +
				"old_text must be copied exactly and appear only once. You may also give a new description or name. " +
				"The user sees the change and approves or rejects it; your turn ends until they do.",
			Parameters: object([]string{"name"}, obj{
				"name": str("The skill's current name, exactly as listed."),
				"edits": obj{
					"type":        "array",
					"description": "Replacements in the instructions, applied in order. Leave out to keep them.",
					"items": object([]string{"old_text", "new_text"}, obj{
						"old_text": str("A passage of the current instructions, exactly as it is, that occurs only once."),
						"new_text": str("The text that replaces it. Empty to delete the passage."),
					}),
				},
				"description": str("A new description. Leave out to keep the current one."),
				"new_name":    str("A new name. Leave out to keep the current one."),
			}),
		},
	},
}

// Defs returns the tools of the enabled groups, in a fixed order.
func Defs(groups []string) []llm.Tool {
	var out []llm.Tool
	for _, g := range AllGroups {
		if has(groups, g) {
			out = append(out, defs[g]...)
		}
	}
	return out
}

func has(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

var guidance = map[string]string{
	GroupArtifacts: "Put substantial standalone work (a web page, an SVG, a document, a complete file or script) in an artifact " +
		"with create_artifact, and change it rather than creating another: edit_artifact for targeted changes, " +
		"update_artifact only when rewriting most of it. Keep short examples, " +
		"one-liners and explanations inline in your reply. After creating or updating an artifact, describe it in a " +
		"sentence or two; don't repeat its content. When the user asks for a report, or a similar formal, printable " +
		"document, write it with create_report instead: a complete HTML document for A4 portrait print, with inline CSS, " +
		"no JavaScript and no external resources. The user sees it rendered and downloads it as a PDF; afterwards " +
		"describe the report in a sentence or two and never paste its HTML into the chat.",
	GroupAsk: "Call ask_user only when you are genuinely blocked on a choice that is the user's to make. " +
		"For anything else, pick a sensible default and mention it.",
	GroupWeb: "Use web_search for recent or uncertain facts and fetch_page to read a result. " +
		"When your answer relies on web results, cite the URLs you used.",
	GroupSandbox: "Use run_command to compute, test code, process files and make documents instead of guessing " +
		"results. Files the user should get go in " + config.OutputsDir + "/, where each becomes an artifact; " +
		"don't also paste their content into your reply. To point to one, link its path, e.g. " +
		"[the report](" + config.OutputsDir + "/report.docx): the link opens it. The machine is emulated and slow: keep commands short and " +
		"avoid needless installs.",
	GroupSkills: "You can improve the user's skills as you work, with their approval. When the user corrects how you " +
		"do a task that one of their skills covers, or states a lasting preference for it, propose the change with " +
		"edit_skill. Propose a new skill with create_skill only for a workflow that is clearly reusable: the user " +
		"asked you to remember it, or you have followed the same detailed steps more than once. Don't propose a " +
		"skill for a one-off task, and don't propose again a change the user rejected.",
}

// Guidance is appended to the instructions when tools are offered. It returns
// "" when no group is enabled.
func Guidance(groups []string) string {
	var lines []string
	for _, g := range AllGroups {
		if has(groups, g) {
			lines = append(lines, guidance[g])
		}
	}
	if len(lines) == 0 {
		return ""
	}
	return "You can call tools. " + strings.Join(lines, " ")
}

// Skill is what the model is told about a skill before it loads it.
type Skill struct{ Name, Description string }

// SkillDef is the use_skill tool.
var SkillDef = llm.Tool{
	Name: UseSkill,
	Description: "Load a skill: instructions the user saved for a particular kind of task. The result is the skill's " +
		"full instructions; follow them for the task at hand. The available skills are listed in your instructions.",
	Parameters: object([]string{"name"}, obj{
		"name": str("The skill's name, exactly as listed."),
	}),
}

// SkillGuidance is appended to the instructions when the user has enabled
// skills: what each is for and how to load one. It returns "" for no skills.
func SkillGuidance(skills []Skill) string {
	if len(skills) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("The user has saved skills: instructions for particular kinds of task. Before doing a task that a skill " +
		"covers, call use_skill with {\"name\": \"<skill name>\"} to load its instructions, then follow them. " +
		"Load a skill once per conversation, and only when the task matches its description. The skills are:")
	for _, s := range skills {
		fmt.Fprintf(&b, "\n- %s: %s", s.Name, s.Description)
	}
	return b.String()
}
