# Vibe Study · Vibe learning for DeepSeek Harness

[中文](README.md)

Let AI be a real tutor inside your session: build a learning outline together, teach lesson by lesson, grade assignments in the chat, and schedule spaced reviews. The AI owns teaching; the plugin owns the facts.

> Originally created by Earzu Chan under the MIT license. This branch continues its work with substantial fixes and features — see [LICENSE.md](LICENSE.md).

## Why it's worth using

Plain chat-based learning has three hard flaws: you forget what you chatted about, progress lives only in the context window, and the course itself is not interactive. DVS puts all three into files.

![Vibe Study overview: outline, review reminder and notes cards in the session header, and the outline tree canvas in the Learning tab](./docs/images/整体.png)

### Every lesson is alive

![Interactive animation in a lesson: drag sliders to see cache-hit behavior change in real time](./docs/images/动画.gif)

- Each lesson artifact is self-contained HTML with diagrams, animations, interactive demos, and inline graded exercises — something you operate, not a Markdown script.
- After completing lessons you can generate **quizzes** to test yourself.
- Don't understand something? Quote text straight from the lesson and ask the AI in a side chat that inherits the lesson context.
- Take notes anytime: a floating notes window inside the lesson can be freely moved and resized.
- Lessons render **fullscreen in-band** in the session, and can be shrunk or reloaded anytime.
- When a lesson is waiting for your answers, a reminder card appears in the session header — click it to jump straight to that lesson, even from another session or the Learning view.

### Grading you can read

![Question-by-question grading: right/wrong marks with explanations, missing concepts for open-ended answers, and next steps](./docs/images/批改.png)

After you submit, the model grades **in the conversation body**: which questions are right or wrong, why a wrong answer was wrong, and what to shore up next. Grading isn't a score hidden in a panel — it's text you can read and follow up on. Only after that does it ask whether to continue.

### Reviews come find you

![Review reminder card in the session header: lesson name and hours overdue, one click to start](./docs/images/复习提醒.png)

![Review plans in the Learning tab: rounds completed, due state, and latest attempt](./docs/images/复习.png)

For things worth keeping long-term, the model creates an FSRS review plan. When due, a card lights up in the session header:

- Shows the lesson name and how many hours overdue (hidden when under an hour)
- Click to start the review and switch back to the conversation automatically
- No hunting through panels

### Notes are yours — and the AI's

![Draggable, resizable notes window for writing anytime](./docs/images/笔记.gif)

- Organized into folders: create, rename, delete
- Editor and viewer are **draggable, resizable, maximizable** floating windows that don't block the conversation
- Viewer renders **Markdown**
- Tag support with multi-tag intersection filtering for the model
- Three permission levels: **AI cannot see** / **AI can read** / **AI can read and edit** (writes always ask for confirmation)
- A **Body only** toggle in the editor hides metadata fields and leaves just the Markdown body

## Installation

```sh
dsh plugin --profile web add dsh-vibe-study
dsh web
```

Requires DeepSeek Harness `>=0.3.0-rc.1 <0.4.0` or `>=0.4.0-rc.1 <0.5.0` (`engines.dsh` is `>=0.3.0-rc.1 <0.4.0-0 || >=0.4.0-rc.1 <0.5.0-0`, covering 0.3.x and 0.4.x including prereleases; verified on `0.4.0-rc.2`) and Node `>=24.9.0`. On 0.4.x hosts `dsh-better-sidebar@0.37.0` or later is optional.

Installing from git directly works too, but `lib/` is not committed — run `pnpm install && pnpm build` first (the `prepare` script also builds automatically during install).

## Getting started

### 1. Enter Vibe Learning

Type in any session:

```text
/learn
```

Optionally append what you want to learn, for example `/learn linear algebra` or `/learn computer networks from scratch`.

The model first asks about your background, goals, and desired pace, then builds a nested outline. Use `activate_outline` to pick which outline the current session is learning — different sessions can work on different outlines.

### 2. Take a lesson

Once the outline is active, the model:

1. Writes a lesson artifact (self-contained interactive HTML) and binds it to the outline node.
2. Presents it in-band in the conversation and waits for you.
3. When you finish and submit, grades you **in the conversation body** and saves a score + comment for the panel.

### 3. Keep going, branch out, or ask

After grading, the session asks how to proceed:

- **Next lesson**: move on along the main line
- **Branch**: ask a question that creates a side-branch lesson growing from the current lesson (side branches can themselves branch further)
- **Return to main line**: come back from a side branch to the main path
- **Ask on the side**: click **Ask** on the lesson header to open a read-only tutor side chat. It inherits context, can read the outline and your notes, and can never change your progress.

### 4. Reviews and quizzes

- Finishing a lesson can produce an FSRS review plan; due reviews appear in the session header.
- When every lesson in a group is complete, the model offers a group-wide quiz.

## Notes

The notes card in the session header and the notes button in a fullscreen lesson open the same notes:

- **Folder, Belongs to, Title, Tags, and AI permissions** are metadata fields. Turn on **Body only** next to the fullscreen button to hide them all.
- **AI permissions**:
  - *AI cannot see*: private to you, never shown to the model
  - *AI can read*: model can read and cite
  - *AI can read and edit*: model can propose edits, each confirmed by you before saving

## Language

Vibe Study supports **Simplified Chinese and English**:

- Go to **Plugins → dsh-vibe-study → Settings** to pick **Language / 语言**:
  - **Auto**: UI text follows DSH's UI language; AI teaching language follows the host language preference
  - **简体中文**: Chinese UI and teaching
  - **English**: English UI, prompts, tool options, and English course artifacts
- Switching language takes effect immediately without restarting the plugin.

## Repository development

```sh
pnpm install
pnpm typecheck
pnpm build
pnpm smoke
```
