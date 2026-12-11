# FLAPPY PIXEL — Retro Arcade Browser Game

A retro arcade Flappy Bird-style browser game built with **HTML5 Canvas**, **CSS**, and **vanilla JavaScript** — with zero external game engines, frameworks, or paid APIs.

---

## Features

- **Retro Arcade Cabinet UI:** CRT-inspired layout with scanline overlay, pixel borders, and dynamic sky palettes that evolve as you advance.
- **Pilot Nickname Entry:** Dedicated nickname registration screen with validation and quick pilot switching.
- **Increasing Difficulty (`LVL 1` – `LVL 5`):** Pipe speed increases, pipe gaps tighten, sky themes shift from sunny day to midnight neon, and pipes begin oscillating vertically at `LVL 4` (score `20+`).
- **Medal Milestones:**
  - **Bronze (`10+`)**
  - **Silver (`20+`)**
  - **Gold (`35+`)**
  - **Platinum (`50+`)**
- **8-Bit Chiptune Audio:** Procedural Web Audio API sound effects (flap, score, milestone fanfare, crash, screen transition) with a persistent mute toggle.
- **Local Leaderboard & Personal Best:** Tracks top 10 device scores, active pilot rank, and personal best clearly labeled as **LOCAL**.

---

## Controls

| Action | Keyboard | Mouse / Touch |
| :--- | :--- | :--- |
| **Start Run / Flap** | `Space`, `ArrowUp`, `W` | Click or Tap canvas |
| **Restart (from Game Over)** | `Space`, `Enter` | Click **PLAY AGAIN** |
| **Toggle Sound** | `M` | Click **SFX: ON / OFF** |

---

## Project Architecture

```text
.
├── .gitignore
├── README.md
└── public/
    ├── index.html   # Arcade layout, Canvas stage, overlay screens, and side panels
    ├── style.css    # Retro CRT cabinet styling and responsive layout
    └── game.js      # Modular game engine, audio synth, and storage adapter
```

### Code Organization (`public/game.js`)

- `CONFIG` & `GAME_STATE`: Tuned physics constants, hitbox dimensions, medal thresholds, and state machine constants (`NICKNAME`, `READY`, `PLAYING`, `DYING`, `GAME_OVER`).
- `StorageService`: Isolated persistence adapter managing `localStorage` reads/writes (`getNickname`, `setNickname`, `getPersonalBest`, `getLeaderboard`, `submitRun`, `clearLeaderboard`, `getMuted`, `setMuted`).
- `SoundEngine`: Zero-dependency Web Audio API 8-bit synthesizer.
- `getDifficultyProfile(score)` & `getMedalForScore(score)`: Pure functions governing progression tiers and milestone awards.
- `FlappyArcadeGame`: Manages the `requestAnimationFrame` delta-time loop, input handling, circle-to-rect collision detection, particle/popup effects, Canvas rendering, and DOM overlay synchronization.

---

## Current Local-Storage Implementation

All player data is currently stored **locally in the browser** via `window.localStorage` (no cloud database or deployment is connected yet):

| Key | Purpose |
| :--- | :--- |
| `flappy_pixel_nickname_v1` | Stores the active pilot nickname |
| `flappy_pixel_personal_best_v1` | Stores the highest score achieved on this browser |
| `flappy_pixel_local_leaderboard_v1` | Stores the sorted top 10 local entries (`nickname`, `score`, `medalId`, `level`, `updatedAt`) |
| `flappy_pixel_muted_v1` | Persists the sound mute toggle state |

Because all persistence flows through `StorageService` (notably `submitRun()` and `getLeaderboard()`), cloud integration (such as Firebase Firestore) can be added later without modifying the core physics or Canvas rendering loop.

---

## Running Locally

Serve the `public/` directory with any static web server (for example, Python or Node.js):

```bash
# Example using Python
python -m http.server 4173 --directory public
```

Then open `http://127.0.0.1:4173` in your browser.
