# Vibe Study · Vibe learning

[中文](DETAIL.zh.md)

Let AI be a real tutor inside your session: build a nested outline together, teach lesson by lesson, grade assignments in the chat body, and schedule spaced reviews. The AI owns teaching; the plugin keeps the facts on disk.

![Vibe Study overview](./images/整体.png)

## Highlights

- **Interactive lessons**: every lesson is self-contained HTML (animations, diagrams, interactive demos, inline checks) presented fullscreen in-band.
- **Readable grading**: after you submit, the model grades in the chat body, then offers next / side-branch / back-to-main / finish choices.
- **Side tutor chat**: click **Ask** on a lesson to open a read-only side tutor that inherits context and never changes progress.
- **Spaced reviews & quizzes**: FSRS review plans surface due reminders in the session header; group quizzes offered when a group finishes.
- **Movable notes**: three AI permission levels and a **Body only** editor mode.
- **One-click jump**: reminder cards for waiting lessons switch to the target session's conversation view and open the lesson.

![Interactive lesson demo](./images/动画.gif)

![Notes window demo](./images/笔记.gif)

## Usage

1. Type `/learn` (optionally with a goal such as `/learn computer networks`) in a session to enter Vibe Learning.
2. The model asks about your background and goals, builds and activates an outline, then authors and presents lessons.
3. Submit answers in the lesson, read the grading in chat, and choose how to continue.

## Language setting

Open **Plugins → dsh-vibe-study → Settings** and choose **Language / 语言**:

- **Auto (DSH UI / system)**: UI text follows DSH's UI language; AI teaching language follows the host language preference.
- **简体中文**: Chinese UI and teaching.
- **English**: English UI, prompts, options, and course artifacts.

Changes apply immediately without restarting the plugin.

## Requirements

DeepSeek Harness `0.3.x` or `0.4.x` (verified on `0.4.0-rc.2`) and Node `>=24.9.0`. Side tutor chat uses the official `@deepseek-ai/dsh-client-ui-sidechat` plugin.
