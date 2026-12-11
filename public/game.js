(() => {
  "use strict";

  /**
   * FLAPPY PIXEL - Retro Arcade Canvas Game
   * Organized cleanly into Config, StorageService (cloud-ready adapter),
   * SoundEngine (Web Audio API), Renderer, and GameEngine.
   */

  const CONFIG = {
    WIDTH: 420,
    HEIGHT: 640,
    GROUND_HEIGHT: 92,
    BIRD_X: 112,
    BIRD_RADIUS: 12,
    GRAVITY: 1450,
    FLAP_VELOCITY: -430,
    MAX_FALL_SPEED: 620,
    PIPE_WIDTH: 62,
    PIPE_CAP_HEIGHT: 24,
    PIPE_CAP_OVERHANG: 5,
    PIPE_MIN_MARGIN: 68,
    MAX_LEADERBOARD_ENTRIES: 10,
    GAMEOVER_RESTART_COOLDOWN_MS: 420,
    MEDALS: [
      { id: "platinum", name: "PLATINUM", icon: "P", threshold: 50, cssClass: "medal-platinum" },
      { id: "gold", name: "GOLD", icon: "G", threshold: 35, cssClass: "medal-gold" },
      { id: "silver", name: "SILVER", icon: "S", threshold: 20, cssClass: "medal-silver" },
      { id: "bronze", name: "BRONZE", icon: "B", threshold: 10, cssClass: "medal-bronze" },
    ],
    STORAGE_KEYS: {
      NICKNAME: "flappy_pixel_nickname_v1",
      PERSONAL_BEST: "flappy_pixel_personal_best_v1",
      LEADERBOARD: "flappy_pixel_local_leaderboard_v1",
      MUTED: "flappy_pixel_muted_v1",
    },
  };

  const GAME_STATE = {
    NICKNAME: "NICKNAME",
    READY: "READY",
    PLAYING: "PLAYING",
    DYING: "DYING",
    GAME_OVER: "GAME_OVER",
  };

  /**
   * StorageService
   * LocalStorage-backed persistence layer designed with a clean interface
   * so Firebase Firestore / cloud leaderboard sync can be added later.
   */
  class StorageService {
    constructor(keys) {
      this.keys = keys;
    }

    _readJson(key, fallback) {
      try {
        const raw = window.localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (_err) {
        return fallback;
      }
    }

    _writeJson(key, value) {
      try {
        window.localStorage.setItem(key, JSON.stringify(value));
      } catch (_err) {
        // Ignore storage quota or private-mode errors gracefully
      }
    }

    getNickname() {
      try {
        return window.localStorage.getItem(this.keys.NICKNAME) || "";
      } catch (_err) {
        return "";
      }
    }

    setNickname(nickname) {
      try {
        window.localStorage.setItem(this.keys.NICKNAME, nickname);
      } catch (_err) {
        // Ignore
      }
    }

    getMuted() {
      try {
        return window.localStorage.getItem(this.keys.MUTED) === "true";
      } catch (_err) {
        return false;
      }
    }

    setMuted(muted) {
      try {
        window.localStorage.setItem(this.keys.MUTED, muted ? "true" : "false");
      } catch (_err) {
        // Ignore
      }
    }

    getPersonalBest() {
      try {
        const val = Number(window.localStorage.getItem(this.keys.PERSONAL_BEST) || 0);
        return Number.isFinite(val) && val > 0 ? val : 0;
      } catch (_err) {
        return 0;
      }
    }

    setPersonalBest(score) {
      try {
        window.localStorage.setItem(this.keys.PERSONAL_BEST, String(score));
      } catch (_err) {
        // Ignore
      }
    }

    getLeaderboard() {
      const list = this._readJson(this.keys.LEADERBOARD, []);
      if (!Array.isArray(list)) return [];
      return list
        .filter((item) => item && typeof item.nickname === "string" && Number.isFinite(item.score))
        .sort((a, b) => b.score - a.score || (a.updatedAt || 0) - (b.updatedAt || 0))
        .slice(0, CONFIG.MAX_LEADERBOARD_ENTRIES);
    }

    /**
     * Records a completed run locally.
     * Future cloud integration point: post { nickname, score, medalId, level }
     * to a Firebase Cloud Function / Firestore collection here.
     */
    submitRun({ nickname, score, medalId, level }) {
      const previousBest = this.getPersonalBest();
      const isNewBest = score > previousBest;
      const personalBest = isNewBest ? score : previousBest;
      if (isNewBest) {
        this.setPersonalBest(personalBest);
      }

      const board = this.getLeaderboard();
      if (score > 0) {
        const existingIndex = board.findIndex(
          (entry) => entry.nickname.toUpperCase() === nickname.toUpperCase()
        );

        if (existingIndex >= 0) {
          if (score >= board[existingIndex].score) {
            board[existingIndex] = {
              nickname,
              score,
              medalId: medalId || "none",
              level,
              updatedAt: Date.now(),
            };
          }
        } else {
          board.push({
            nickname,
            score,
            medalId: medalId || "none",
            level,
            updatedAt: Date.now(),
          });
        }
      }

      const sorted = board
        .sort((a, b) => b.score - a.score || (a.updatedAt || 0) - (b.updatedAt || 0))
        .slice(0, CONFIG.MAX_LEADERBOARD_ENTRIES);

      this._writeJson(this.keys.LEADERBOARD, sorted);

      return {
        isNewBest,
        personalBest,
        leaderboard: sorted,
      };
    }

    clearLeaderboard() {
      try {
        window.localStorage.removeItem(this.keys.LEADERBOARD);
        window.localStorage.removeItem(this.keys.PERSONAL_BEST);
      } catch (_err) {
        // Ignore
      }
    }
  }

  /**
   * SoundEngine
   * Zero-dependency retro 8-bit Web Audio API synthesizer.
   */
  class SoundEngine {
    constructor(muted = false) {
      this.muted = muted;
      this.ctx = null;
    }

    setMuted(muted) {
      this.muted = muted;
    }

    _ensureContext() {
      if (this.muted) return null;
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      if (!this.ctx) {
        this.ctx = new AudioCtx();
      }
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    }

    _tone(freqStart, freqEnd, duration, type = "square", gainPeak = 0.08, delay = 0) {
      const ctx = this._ensureContext();
      if (!ctx) return;

      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(gainPeak, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc.connect(gain);
      gain.connect(ctx.destination);

      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playFlap() {
      this._tone(280, 540, 0.09, "triangle", 0.11);
    }

    playScore() {
      this._tone(987.77, 987.77, 0.07, "square", 0.06, 0);
      this._tone(1318.51, 1318.51, 0.14, "square", 0.06, 0.06);
    }

    playMilestone() {
      this._tone(523.25, 523.25, 0.08, "square", 0.07, 0);
      this._tone(659.25, 659.25, 0.08, "square", 0.07, 0.08);
      this._tone(783.99, 783.99, 0.09, "square", 0.07, 0.16);
      this._tone(1046.5, 1046.5, 0.2, "square", 0.08, 0.24);
    }

    playHit() {
      this._tone(180, 48, 0.22, "sawtooth", 0.14);
      this._tone(110, 38, 0.25, "square", 0.1, 0.03);
    }

    playSwoosh() {
      this._tone(220, 420, 0.11, "sine", 0.06);
    }
  }

  /**
   * Difficulty scaling curve based on current score.
   */
  function getDifficultyProfile(score) {
    if (score >= 35) {
      const extra = Math.min(35, (score - 35) * 1.5);
      return {
        level: 5,
        label: "LVL 5",
        speed: 245 + extra,
        gap: 122,
        spawnInterval: 1.16,
        oscillateChance: 0.65,
        oscillateAmp: 26,
        skyTop: "#0e102b",
        skyBottom: "#2b1d52",
        starsAlpha: 0.9,
      };
    }
    if (score >= 20) {
      return {
        level: 4,
        label: "LVL 4",
        speed: 225,
        gap: 132,
        spawnInterval: 1.25,
        oscillateChance: 0.45,
        oscillateAmp: 20,
        skyTop: "#172047",
        skyBottom: "#364d8c",
        starsAlpha: 0.65,
      };
    }
    if (score >= 12) {
      return {
        level: 3,
        label: "LVL 3",
        speed: 205,
        gap: 142,
        spawnInterval: 1.34,
        oscillateChance: 0,
        oscillateAmp: 0,
        skyTop: "#4b3878",
        skyBottom: "#eb7c6a",
        starsAlpha: 0.25,
      };
    }
    if (score >= 5) {
      return {
        level: 2,
        label: "LVL 2",
        speed: 185,
        gap: 152,
        spawnInterval: 1.44,
        oscillateChance: 0,
        oscillateAmp: 0,
        skyTop: "#3694c4",
        skyBottom: "#f5c278",
        starsAlpha: 0,
      };
    }
    return {
      level: 1,
      label: "LVL 1",
      speed: 165,
      gap: 162,
      spawnInterval: 1.55,
      oscillateChance: 0,
      oscillateAmp: 0,
      skyTop: "#3da9c7",
      skyBottom: "#9de3ed",
      starsAlpha: 0,
    };
  }

  function getMedalForScore(score) {
    for (const medal of CONFIG.MEDALS) {
      if (score >= medal.threshold) {
        return medal;
      }
    }
    return null;
  }

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  /**
   * Main Game Controller
   */
  class FlappyArcadeGame {
    constructor() {
      this.canvas = document.getElementById("game-canvas");
      this.ctx = this.canvas.getContext("2d");

      this.storage = new StorageService(CONFIG.STORAGE_KEYS);
      this.sound = new SoundEngine(this.storage.getMuted());

      this.ui = {
        headerNickname: document.getElementById("header-nickname"),
        headerBest: document.getElementById("header-best"),
        muteBtn: document.getElementById("mute-btn"),

        screenNickname: document.getElementById("screen-nickname"),
        nicknameForm: document.getElementById("nickname-form"),
        nicknameInput: document.getElementById("nickname-input"),
        nicknameError: document.getElementById("nickname-error"),

        screenStart: document.getElementById("screen-start"),
        startNickname: document.getElementById("start-nickname"),
        startBest: document.getElementById("start-best"),
        startPlayBtn: document.getElementById("start-play-btn"),
        startChangeNickBtn: document.getElementById("start-change-nick-btn"),

        screenGameOver: document.getElementById("screen-gameover"),
        newBestBanner: document.getElementById("new-best-banner"),
        gameoverMedalBadge: document.getElementById("gameover-medal-badge"),
        gameoverMedalIcon: document.getElementById("gameover-medal-icon"),
        gameoverMedalName: document.getElementById("gameover-medal-name"),
        gameoverScore: document.getElementById("gameover-score"),
        gameoverBest: document.getElementById("gameover-best"),
        gameoverLevel: document.getElementById("gameover-level"),
        restartBtn: document.getElementById("restart-btn"),
        gameoverChangeNickBtn: document.getElementById("gameover-change-nick-btn"),

        leaderboardList: document.getElementById("leaderboard-list"),
        clearBoardBtn: document.getElementById("clear-board-btn"),
        milestonesList: document.getElementById("milestones-list"),
      };

      this.nickname = this.storage.getNickname() || "";
      this.personalBest = this.storage.getPersonalBest();

      this.state = GAME_STATE.NICKNAME;
      this.score = 0;
      this.difficulty = getDifficultyProfile(0);
      this.lastLevel = 1;
      this.gameOverAt = 0;

      this.bird = {
        x: CONFIG.BIRD_X,
        y: (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT) * 0.45,
        vy: 0,
        rotation: 0,
        wingTimer: 0,
        wingFrame: 0,
      };

      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.clouds = this._createClouds();
      this.stars = this._createStars();

      this.spawnTimer = 0;
      this.groundOffset = 0;
      this.cityOffset = 0;
      this.flashAlpha = 0;
      this.shakeTime = 0;
      this.elapsed = 0;
      this.lastFrameTime = performance.now();

      this._bindEvents();
      this._syncUI();
      this._openInitialScreen();
      requestAnimationFrame((ts) => this._loop(ts));
    }

    _createClouds() {
      return [
        { x: 40, y: 85, w: 66, speed: 14 },
        { x: 195, y: 140, w: 84, speed: 10 },
        { x: 340, y: 68, w: 58, speed: 18 },
      ];
    }

    _createStars() {
      const stars = [];
      for (let i = 0; i < 28; i += 1) {
        stars.push({
          x: (i * 53 + 19) % CONFIG.WIDTH,
          y: (i * 37 + 11) % (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT - 120),
          size: i % 3 === 0 ? 3 : 2,
          phase: i * 0.7,
        });
      }
      return stars;
    }

    _bindEvents() {
      // Nickname form submission
      this.ui.nicknameForm.addEventListener("submit", (e) => {
        e.preventDefault();
        this._handleNicknameSubmit();
      });

      this.ui.nicknameInput.addEventListener("input", () => {
        this.ui.nicknameError.textContent = "";
      });

      // Start screen buttons
      this.ui.startPlayBtn.addEventListener("click", () => {
        this._startAndFlap();
      });

      this.ui.startChangeNickBtn.addEventListener("click", () => {
        this._showNicknameScreen();
      });

      // Game Over buttons
      this.ui.restartBtn.addEventListener("click", () => {
        this._resetToReady();
      });

      this.ui.gameoverChangeNickBtn.addEventListener("click", () => {
        this._showNicknameScreen();
      });

      // Mute button
      this.ui.muteBtn.addEventListener("click", () => {
        this._toggleMute();
        this.ui.muteBtn.blur();
      });

      // Clear local leaderboard
      this.ui.clearBoardBtn.addEventListener("click", () => {
        this.storage.clearLeaderboard();
        this.personalBest = 0;
        this.ui.gameoverBest.textContent = "0";
        this.ui.newBestBanner.classList.add("hidden");
        this._syncUI();
        this.ui.clearBoardBtn.blur();
      });

      // Pointer / Mouse / Touch controls on canvas
      this.canvas.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        this._handleActionInput();
      });

      // Clicking transparent start overlay outside buttons also starts play
      this.ui.screenStart.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        e.preventDefault();
        this._handleActionInput();
      });

      // Keyboard controls
      window.addEventListener("keydown", (e) => {
        const activeTag = document.activeElement ? document.activeElement.tagName : "";
        const isTyping = activeTag === "INPUT" || activeTag === "TEXTAREA";

        if (isTyping) {
          return;
        }

        if (e.code === "KeyM") {
          e.preventDefault();
          this._toggleMute();
          return;
        }

        if (e.code === "Space" || e.code === "ArrowUp" || e.code === "KeyW") {
          e.preventDefault();
          if (e.repeat) return;
          this._handleActionInput();
          return;
        }

        if (e.code === "Enter" && this.state === GAME_STATE.GAME_OVER) {
          e.preventDefault();
          this._resetToReady();
        }
      });
    }

    _openInitialScreen() {
      if (this.nickname) {
        this.ui.nicknameInput.value = this.nickname;
      }
      this._showNicknameScreen();
    }

    _showNicknameScreen() {
      this.state = GAME_STATE.NICKNAME;
      this.ui.nicknameError.textContent = "";
      this.ui.nicknameInput.value = this.nickname;
      this.ui.screenNickname.classList.remove("hidden");
      this.ui.screenStart.classList.add("hidden");
      this.ui.screenGameOver.classList.add("hidden");
      setTimeout(() => this.ui.nicknameInput.focus(), 30);
    }

    _handleNicknameSubmit() {
      const cleaned = this.ui.nicknameInput.value
        .trim()
        .replace(/[^a-zA-Z0-9 _-]/g, "")
        .slice(0, 12)
        .toUpperCase();

      if (cleaned.length < 2) {
        this.ui.nicknameError.textContent = "ENTER AT LEAST 2 CHARACTERS (A-Z, 0-9).";
        this.ui.nicknameInput.focus();
        return;
      }

      this.nickname = cleaned;
      this.storage.setNickname(this.nickname);
      this.ui.nicknameInput.blur();
      this.sound.playSwoosh();
      this._resetToReady();
    }

    _resetToReady() {
      this.state = GAME_STATE.READY;
      this.score = 0;
      this.difficulty = getDifficultyProfile(0);
      this.lastLevel = 1;
      this.pipes = [];
      this.particles = [];
      this.popups = [];
      this.spawnTimer = 0.25;
      this.flashAlpha = 0;
      this.shakeTime = 0;

      this.bird.x = CONFIG.BIRD_X;
      this.bird.y = (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT) * 0.45;
      this.bird.vy = 0;
      this.bird.rotation = 0;

      this.ui.nicknameInput.blur();
      this.ui.screenNickname.classList.add("hidden");
      this.ui.screenGameOver.classList.add("hidden");
      this.ui.screenStart.classList.remove("hidden");
      this._syncUI();
    }

    _startAndFlap() {
      if (this.state !== GAME_STATE.READY) return;
      this.state = GAME_STATE.PLAYING;
      this.ui.screenStart.classList.add("hidden");
      this.spawnTimer = 0.2;
      this._flap();
    }

    _handleActionInput() {
      if (this.state === GAME_STATE.READY) {
        this._startAndFlap();
      } else if (this.state === GAME_STATE.PLAYING) {
        this._flap();
      } else if (this.state === GAME_STATE.GAME_OVER) {
        if (performance.now() - this.gameOverAt >= CONFIG.GAMEOVER_RESTART_COOLDOWN_MS) {
          this._resetToReady();
        }
      }
    }

    _flap() {
      this.bird.vy = CONFIG.FLAP_VELOCITY;
      this.bird.rotation = -0.45;
      this.sound.playFlap();
      this._spawnFlapParticles();
    }

    _toggleMute() {
      const next = !this.sound.muted;
      this.sound.setMuted(next);
      this.storage.setMuted(next);
      this._syncMuteButton();
    }

    _syncMuteButton() {
      const muted = this.sound.muted;
      this.ui.muteBtn.textContent = muted ? "SFX: OFF" : "SFX: ON";
      this.ui.muteBtn.setAttribute("aria-pressed", muted ? "true" : "false");
      this.ui.muteBtn.classList.toggle("retro-btn--muted", muted);
    }

    _syncUI() {
      const displayNick = this.nickname || "---";
      this.ui.headerNickname.textContent = displayNick;
      this.ui.startNickname.textContent = displayNick;
      this.ui.headerBest.textContent = String(this.personalBest);
      this.ui.startBest.textContent = String(this.personalBest);

      this._syncMuteButton();
      this._renderLeaderboard();
      this._renderMilestones();
    }

    _renderLeaderboard() {
      const entries = this.storage.getLeaderboard();
      const listEl = this.ui.leaderboardList;
      listEl.innerHTML = "";

      if (entries.length === 0) {
        const empty = document.createElement("li");
        empty.className = "leaderboard-empty";
        empty.textContent = "NO LOCAL SCORES YET — PLAY A RUN!";
        listEl.appendChild(empty);
        return;
      }

      entries.forEach((entry, index) => {
        const li = document.createElement("li");
        const isCurrentPilot =
          this.nickname && entry.nickname.toUpperCase() === this.nickname.toUpperCase();
        li.className = `lb-row${isCurrentPilot ? " lb-row--active" : ""}`;

        const rankSpan = document.createElement("span");
        rankSpan.className = "lb-rank";
        rankSpan.textContent = `#${index + 1}`;

        const nameSpan = document.createElement("span");
        nameSpan.className = "lb-name";
        nameSpan.textContent = entry.nickname;
        if (isCurrentPilot) {
          const youTag = document.createElement("span");
          youTag.className = "lb-tag";
          youTag.textContent = "YOU";
          nameSpan.appendChild(youTag);
        }

        const medal = CONFIG.MEDALS.find((m) => m.id === entry.medalId);
        const medalSpan = document.createElement("span");
        medalSpan.className = `lb-medal ${medal ? medal.cssClass : "medal-none"}`;
        medalSpan.textContent = medal ? medal.icon : "—";
        medalSpan.title = medal ? `${medal.name} MEDAL` : "No Medal";

        const scoreSpan = document.createElement("span");
        scoreSpan.className = "lb-score";
        scoreSpan.textContent = String(entry.score);

        li.append(rankSpan, nameSpan, medalSpan, scoreSpan);
        listEl.appendChild(li);
      });
    }

    _renderMilestones() {
      const best = this.personalBest;
      const items = this.ui.milestonesList.querySelectorAll(".milestone-item");
      items.forEach((item) => {
        const threshold = Number(item.dataset.threshold || 0);
        const unlocked = best >= threshold;
        item.classList.toggle("unlocked", unlocked);
        const statusEl = item.querySelector(".milestone-status");
        if (statusEl) {
          statusEl.textContent = unlocked ? "UNLOCKED" : "LOCKED";
        }
      });
    }

    _spawnFlapParticles() {
      for (let i = 0; i < 5; i += 1) {
        this.particles.push({
          x: this.bird.x - 12,
          y: this.bird.y + 4 + (Math.random() * 8 - 4),
          vx: -60 - Math.random() * 60,
          vy: 30 + Math.random() * 60,
          size: 3 + Math.random() * 3,
          life: 0.32,
          maxLife: 0.32,
          color: "#fff8d6",
        });
      }
    }

    _spawnScoreParticles(x, y, color = "#ffd447") {
      for (let i = 0; i < 10; i += 1) {
        const angle = (Math.PI * 2 * i) / 10;
        const speed = 70 + Math.random() * 70;
        this.particles.push({
          x,
          y,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 4,
          life: 0.45,
          maxLife: 0.45,
          color,
        });
      }
    }

    _addPopup(text, x, y, color = "#ffd447") {
      this.popups.push({
        text,
        x,
        y,
        vy: -42,
        life: 0.95,
        maxLife: 0.95,
        color,
      });
    }

    _spawnPipe() {
      const playableHeight = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      const gap = this.difficulty.gap;
      const minCenter = CONFIG.PIPE_MIN_MARGIN + gap / 2;
      const maxCenter = playableHeight - CONFIG.PIPE_MIN_MARGIN - gap / 2;
      const baseGapY = minCenter + Math.random() * Math.max(10, maxCenter - minCenter);

      const shouldOscillate =
        this.difficulty.oscillateChance > 0 && Math.random() < this.difficulty.oscillateChance;

      this.pipes.push({
        x: CONFIG.WIDTH + 20,
        baseGapY,
        gapY: baseGapY,
        gap,
        passed: false,
        oscillate: shouldOscillate,
        oscAmp: shouldOscillate ? this.difficulty.oscillateAmp : 0,
        oscPhase: Math.random() * Math.PI * 2,
        oscSpeed: 2.1,
      });
    }

    _triggerCrash() {
      if (this.state === GAME_STATE.DYING || this.state === GAME_STATE.GAME_OVER) return;
      this.state = GAME_STATE.DYING;
      this.flashAlpha = 0.85;
      this.shakeTime = 0.24;
      this.bird.vy = Math.max(this.bird.vy, 120);
      this.sound.playHit();
    }

    _finishGameOver() {
      this.state = GAME_STATE.GAME_OVER;
      this.gameOverAt = performance.now();

      const medal = getMedalForScore(this.score);
      const result = this.storage.submitRun({
        nickname: this.nickname || "PILOT",
        score: this.score,
        medalId: medal ? medal.id : "none",
        level: this.difficulty.level,
      });

      this.personalBest = result.personalBest;
      this._syncUI();

      // Populate Game Over scorecard
      this.ui.gameoverScore.textContent = String(this.score);
      this.ui.gameoverBest.textContent = String(this.personalBest);
      this.ui.gameoverLevel.textContent = this.difficulty.label;
      this.ui.newBestBanner.classList.toggle("hidden", !result.isNewBest);

      this.ui.gameoverMedalBadge.className = `medal-disc ${medal ? medal.cssClass : "medal-none"}`;
      this.ui.gameoverMedalIcon.textContent = medal ? medal.icon : "—";
      this.ui.gameoverMedalName.textContent = medal ? medal.name : "NONE";

      this.ui.screenGameOver.classList.remove("hidden");
    }

    _loop(timestamp) {
      const dt = Math.min(0.05, Math.max(0.001, (timestamp - this.lastFrameTime) / 1000));
      this.lastFrameTime = timestamp;

      this._update(dt);
      this._render();

      requestAnimationFrame((ts) => this._loop(ts));
    }

    _update(dt) {
      this.elapsed += dt;

      if (this.flashAlpha > 0) {
        this.flashAlpha = Math.max(0, this.flashAlpha - dt * 2.8);
      }
      if (this.shakeTime > 0) {
        this.shakeTime = Math.max(0, this.shakeTime - dt);
      }

      // Wing animation
      this.bird.wingTimer += dt;
      if (this.bird.wingTimer >= 0.1) {
        this.bird.wingTimer = 0;
        this.bird.wingFrame = (this.bird.wingFrame + 1) % 3;
      }

      // Clouds drift gently in all states
      for (const cloud of this.clouds) {
        cloud.x -= cloud.speed * dt;
        if (cloud.x + cloud.w < -10) {
          cloud.x = CONFIG.WIDTH + 20;
        }
      }

      // Ground & skyline scroll in READY, NICKNAME, and PLAYING
      if (
        this.state === GAME_STATE.NICKNAME ||
        this.state === GAME_STATE.READY ||
        this.state === GAME_STATE.PLAYING
      ) {
        const scrollSpeed =
          this.state === GAME_STATE.PLAYING ? this.difficulty.speed : 95;
        this.groundOffset = (this.groundOffset + scrollSpeed * dt) % 24;
        this.cityOffset = (this.cityOffset + scrollSpeed * 0.25 * dt) % 140;
      }

      // Idle hover animation before starting
      if (this.state === GAME_STATE.NICKNAME || this.state === GAME_STATE.READY) {
        const baseHoverY = (CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT) * 0.45;
        this.bird.y = baseHoverY + Math.sin(this.elapsed * 4.2) * 8;
        this.bird.rotation = 0;
      }

      // Active gameplay update
      if (this.state === GAME_STATE.PLAYING) {
        this.bird.vy = Math.min(CONFIG.MAX_FALL_SPEED, this.bird.vy + CONFIG.GRAVITY * dt);
        this.bird.y += this.bird.vy * dt;

        // Smooth tilt from upward flap (-25 deg) to downward dive (+78 deg)
        const targetRot = clamp(this.bird.vy / 460, -0.44, 1.36);
        this.bird.rotation += (targetRot - this.bird.rotation) * Math.min(1, dt * 10);

        // Ceiling guard
        if (this.bird.y - CONFIG.BIRD_RADIUS < 0) {
          this.bird.y = CONFIG.BIRD_RADIUS;
          this.bird.vy = 0;
        }

        // Spawn pipes
        this.spawnTimer -= dt;
        if (this.spawnTimer <= 0) {
          this._spawnPipe();
          this.spawnTimer = this.difficulty.spawnInterval;
        }

        // Move & check pipes
        const playableHeight = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
        for (let i = this.pipes.length - 1; i >= 0; i -= 1) {
          const pipe = this.pipes[i];
          pipe.x -= this.difficulty.speed * dt;

          if (pipe.oscillate) {
            pipe.oscPhase += pipe.oscSpeed * dt;
            const minC = CONFIG.PIPE_MIN_MARGIN + pipe.gap / 2;
            const maxC = playableHeight - CONFIG.PIPE_MIN_MARGIN - pipe.gap / 2;
            pipe.gapY = clamp(
              pipe.baseGapY + Math.sin(pipe.oscPhase) * pipe.oscAmp,
              minC,
              maxC
            );
          }

          // Score check
          if (!pipe.passed && pipe.x + CONFIG.PIPE_WIDTH < this.bird.x) {
            pipe.passed = true;
            this._onScorePoint(pipe.x + CONFIG.PIPE_WIDTH / 2, pipe.gapY);
          }

          // Collision check (circle vs top and bottom pipe rects)
          const topHeight = pipe.gapY - pipe.gap / 2;
          const bottomY = pipe.gapY + pipe.gap / 2;
          if (
            this._circleIntersectsRect(
              this.bird.x,
              this.bird.y,
              CONFIG.BIRD_RADIUS,
              pipe.x,
              0,
              CONFIG.PIPE_WIDTH,
              topHeight
            ) ||
            this._circleIntersectsRect(
              this.bird.x,
              this.bird.y,
              CONFIG.BIRD_RADIUS,
              pipe.x,
              bottomY,
              CONFIG.PIPE_WIDTH,
              playableHeight - bottomY
            )
          ) {
            this._triggerCrash();
          }

          if (pipe.x + CONFIG.PIPE_WIDTH + 16 < 0) {
            this.pipes.splice(i, 1);
          }
        }

        // Ground collision
        if (this.bird.y + CONFIG.BIRD_RADIUS >= playableHeight) {
          this.bird.y = playableHeight - CONFIG.BIRD_RADIUS;
          this._triggerCrash();
        }
      }

      // Dying fall-to-ground animation
      if (this.state === GAME_STATE.DYING) {
        const playableHeight = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
        this.bird.vy = Math.min(CONFIG.MAX_FALL_SPEED, this.bird.vy + CONFIG.GRAVITY * dt);
        this.bird.y += this.bird.vy * dt;
        this.bird.rotation = Math.min(1.45, this.bird.rotation + dt * 6);

        if (this.bird.y + CONFIG.BIRD_RADIUS >= playableHeight) {
          this.bird.y = playableHeight - CONFIG.BIRD_RADIUS;
          this._finishGameOver();
        }
      }

      // Update particles
      for (let i = this.particles.length - 1; i >= 0; i -= 1) {
        const p = this.particles[i];
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
        }
      }

      // Update floating popups
      for (let i = this.popups.length - 1; i >= 0; i -= 1) {
        const pop = this.popups[i];
        pop.y += pop.vy * dt;
        pop.life -= dt;
        if (pop.life <= 0) {
          this.popups.splice(i, 1);
        }
      }
    }

    _onScorePoint(x, y) {
      this.score += 1;
      const nextDifficulty = getDifficultyProfile(this.score);
      const leveledUp = nextDifficulty.level > this.lastLevel;
      this.difficulty = nextDifficulty;
      this.lastLevel = nextDifficulty.level;

      const unlockedMedal = CONFIG.MEDALS.find((m) => m.threshold === this.score);
      if (unlockedMedal) {
        this.sound.playMilestone();
        this._spawnScoreParticles(this.bird.x, this.bird.y, "#4deeea");
        this._addPopup(`${unlockedMedal.name}!`, this.bird.x, this.bird.y - 28, "#4deeea");
      } else if (leveledUp) {
        this.sound.playMilestone();
        this._spawnScoreParticles(x, y, "#ffd447");
        this._addPopup(`${this.difficulty.label} SPEED UP!`, CONFIG.WIDTH / 2, 130, "#ffd447");
      } else {
        this.sound.playScore();
        this._addPopup("+1", this.bird.x + 14, this.bird.y - 22, "#ffd447");
      }
    }

    _circleIntersectsRect(cx, cy, r, rx, ry, rw, rh) {
      const closestX = clamp(cx, rx, rx + rw);
      const closestY = clamp(cy, ry, ry + rh);
      const dx = cx - closestX;
      const dy = cy - closestY;
      return dx * dx + dy * dy < r * r;
    }

    _render() {
      const ctx = this.ctx;
      ctx.save();

      // Screen shake on impact
      if (this.shakeTime > 0) {
        const mag = 6 * (this.shakeTime / 0.24);
        ctx.translate((Math.random() * 2 - 1) * mag, (Math.random() * 2 - 1) * mag);
      }

      this._drawSky(ctx);
      this._drawClouds(ctx);
      this._drawCityline(ctx);
      this._drawPipes(ctx);
      this._drawGround(ctx);
      this._drawParticles(ctx);
      this._drawBird(ctx);
      this._drawPopups(ctx);

      if (this.state === GAME_STATE.PLAYING || this.state === GAME_STATE.DYING) {
        this._drawHUD(ctx);
      }

      if (this.flashAlpha > 0) {
        ctx.fillStyle = `rgba(255, 255, 255, ${this.flashAlpha})`;
        ctx.fillRect(0, 0, CONFIG.WIDTH, CONFIG.HEIGHT);
      }

      ctx.restore();
    }

    _drawSky(ctx) {
      const playableHeight = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      const grad = ctx.createLinearGradient(0, 0, 0, playableHeight);
      grad.addColorStop(0, this.difficulty.skyTop);
      grad.addColorStop(1, this.difficulty.skyBottom);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, CONFIG.WIDTH, playableHeight);

      // Retro stars in dusk/night tiers
      if (this.difficulty.starsAlpha > 0) {
        for (const star of this.stars) {
          const twinkle = 0.55 + 0.45 * Math.sin(this.elapsed * 3 + star.phase);
          ctx.fillStyle = `rgba(255, 250, 210, ${this.difficulty.starsAlpha * twinkle})`;
          ctx.fillRect(star.x, star.y, star.size, star.size);
        }
      }
    }

    _drawClouds(ctx) {
      ctx.fillStyle = "rgba(255, 255, 255, 0.78)";
      for (const c of this.clouds) {
        const x = Math.round(c.x);
        const y = Math.round(c.y);
        ctx.fillRect(x, y, c.w, 16);
        ctx.fillRect(x + 10, y - 10, c.w - 22, 12);
        ctx.fillRect(x + 20, y - 16, c.w - 42, 8);
      }
    }

    _drawCityline(ctx) {
      const baseY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      const buildings = [
        { offset: 0, w: 32, h: 64 },
        { offset: 36, w: 26, h: 92 },
        { offset: 66, w: 38, h: 52 },
        { offset: 108, w: 28, h: 78 },
      ];

      ctx.fillStyle = "rgba(25, 36, 68, 0.45)";
      for (let tile = -140; tile < CONFIG.WIDTH + 140; tile += 140) {
        const startX = Math.round(tile - this.cityOffset);
        for (const b of buildings) {
          ctx.fillRect(startX + b.offset, baseY - b.h, b.w, b.h);
        }
      }

      // Pixel bushes along horizon
      ctx.fillStyle = "#2d8f4e";
      ctx.fillRect(0, baseY - 16, CONFIG.WIDTH, 16);
      ctx.fillStyle = "#3cb563";
      for (let x = -Math.round(this.cityOffset % 36); x < CONFIG.WIDTH + 36; x += 36) {
        ctx.fillRect(x, baseY - 22, 24, 10);
      }
    }

    _drawPipes(ctx) {
      const playableHeight = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;
      const isNight = this.difficulty.level >= 4;
      const bodyColor = isNight ? "#2bb673" : "#44c74c";
      const highlightColor = isNight ? "#6ee7b7" : "#8cf279";
      const shadowColor = isNight ? "#156e43" : "#25872b";

      for (const pipe of this.pipes) {
        const x = Math.round(pipe.x);
        const topHeight = Math.round(pipe.gapY - pipe.gap / 2);
        const bottomY = Math.round(pipe.gapY + pipe.gap / 2);
        const bottomHeight = playableHeight - bottomY;

        this._drawPipeColumn(ctx, x, 0, CONFIG.PIPE_WIDTH, topHeight, true, bodyColor, highlightColor, shadowColor);
        this._drawPipeColumn(
          ctx,
          x,
          bottomY,
          CONFIG.PIPE_WIDTH,
          bottomHeight,
          false,
          bodyColor,
          highlightColor,
          shadowColor
        );
      }
    }

    _drawPipeColumn(ctx, x, y, w, h, capAtBottom, bodyColor, highlightColor, shadowColor) {
      if (h <= 0) return;

      // Pipe shaft
      ctx.fillStyle = bodyColor;
      ctx.fillRect(x, y, w, h);

      ctx.fillStyle = highlightColor;
      ctx.fillRect(x + 6, y, 8, h);

      ctx.fillStyle = shadowColor;
      ctx.fillRect(x + w - 12, y, 10, h);

      ctx.strokeStyle = "#101828";
      ctx.lineWidth = 3;
      ctx.strokeRect(x, y, w, h);

      // Pipe rim cap
      const capX = x - CONFIG.PIPE_CAP_OVERHANG;
      const capW = w + CONFIG.PIPE_CAP_OVERHANG * 2;
      const capH = Math.min(CONFIG.PIPE_CAP_HEIGHT, h);
      const capY = capAtBottom ? y + h - capH : y;

      ctx.fillStyle = bodyColor;
      ctx.fillRect(capX, capY, capW, capH);

      ctx.fillStyle = highlightColor;
      ctx.fillRect(capX + 6, capY + 2, 10, capH - 4);

      ctx.fillStyle = shadowColor;
      ctx.fillRect(capX + capW - 14, capY + 2, 12, capH - 4);

      ctx.strokeRect(capX, capY, capW, capH);
    }

    _drawGround(ctx) {
      const groundY = CONFIG.HEIGHT - CONFIG.GROUND_HEIGHT;

      // Top grass border
      ctx.fillStyle = "#56d65b";
      ctx.fillRect(0, groundY, CONFIG.WIDTH, 16);

      // Scrolling chevron stripes
      ctx.fillStyle = "#339c3a";
      const offset = Math.round(this.groundOffset);
      for (let x = -offset - 24; x < CONFIG.WIDTH + 24; x += 24) {
        ctx.fillRect(x, groundY + 4, 12, 8);
      }

      // Dirt base
      ctx.fillStyle = "#d4b46a";
      ctx.fillRect(0, groundY + 16, CONFIG.WIDTH, CONFIG.GROUND_HEIGHT - 16);

      ctx.fillStyle = "#ba974b";
      ctx.fillRect(0, groundY + 26, CONFIG.WIDTH, 6);

      // Dark horizon line
      ctx.fillStyle = "#101828";
      ctx.fillRect(0, groundY, CONFIG.WIDTH, 3);
      ctx.fillRect(0, groundY + 15, CONFIG.WIDTH, 3);
    }

    _drawBird(ctx) {
      ctx.save();
      ctx.translate(Math.round(this.bird.x), Math.round(this.bird.y));
      ctx.rotate(this.bird.rotation);

      // Pixel-art bird body
      ctx.fillStyle = "#101828";
      ctx.fillRect(-17, -13, 34, 26);

      ctx.fillStyle = "#ffd447";
      ctx.fillRect(-14, -10, 28, 20);

      // Belly highlight
      ctx.fillStyle = "#fff1a8";
      ctx.fillRect(-10, -8, 16, 8);

      // Eye
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(3, -8, 9, 9);
      ctx.fillStyle = "#101828";
      ctx.fillRect(8, -5, 4, 4);

      // Beak
      ctx.fillStyle = "#ff6b35";
      ctx.fillRect(10, 1, 12, 7);
      ctx.fillStyle = "#101828";
      ctx.fillRect(10, 4, 12, 2);

      // Animated wing
      const wingOffsets = [-5, 0, 5];
      const wingY = wingOffsets[this.bird.wingFrame];
      ctx.fillStyle = "#f59e0b";
      ctx.fillRect(-13, wingY - 2, 14, 9);
      ctx.strokeStyle = "#101828";
      ctx.lineWidth = 2;
      ctx.strokeRect(-13, wingY - 2, 14, 9);

      ctx.restore();
    }

    _drawParticles(ctx) {
      for (const p of this.particles) {
        const alpha = clamp(p.life / p.maxLife, 0, 1);
        ctx.globalAlpha = alpha;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x), Math.round(p.y), p.size, p.size);
      }
      ctx.globalAlpha = 1;
    }

    _drawPopups(ctx) {
      ctx.save();
      ctx.font = 'bold 15px "Courier New", monospace';
      ctx.textAlign = "center";
      for (const pop of this.popups) {
        ctx.globalAlpha = clamp(pop.life / pop.maxLife, 0, 1);
        ctx.fillStyle = "#090c18";
        ctx.fillText(pop.text, Math.round(pop.x) + 2, Math.round(pop.y) + 2);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, Math.round(pop.x), Math.round(pop.y));
      }
      ctx.restore();
    }

    _drawHUD(ctx) {
      ctx.save();

      // Big centered arcade score
      ctx.font = 'bold 42px "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = "#090c18";
      ctx.fillText(String(this.score), CONFIG.WIDTH / 2 + 3, 63);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(String(this.score), CONFIG.WIDTH / 2, 60);

      // Difficulty tier badge top-left
      ctx.fillStyle = "rgba(12, 15, 29, 0.78)";
      ctx.fillRect(12, 12, 74, 24);
      ctx.strokeStyle = "#4deeea";
      ctx.lineWidth = 2;
      ctx.strokeRect(12, 12, 74, 24);

      ctx.font = 'bold 13px "Courier New", monospace';
      ctx.textAlign = "center";
      ctx.fillStyle = "#4deeea";
      ctx.fillText(this.difficulty.label, 49, 29);

      // Personal best top-right
      ctx.fillStyle = "rgba(12, 15, 29, 0.78)";
      ctx.fillRect(CONFIG.WIDTH - 108, 12, 96, 24);
      ctx.strokeStyle = "#ffd447";
      ctx.strokeRect(CONFIG.WIDTH - 108, 12, 96, 24);

      ctx.fillStyle = "#ffd447";
      ctx.fillText(`BEST:${Math.max(this.personalBest, this.score)}`, CONFIG.WIDTH - 60, 29);

      // Current earned medal indicator if >= 10
      const medal = getMedalForScore(this.score);
      if (medal) {
        ctx.fillStyle = "rgba(12, 15, 29, 0.78)";
        ctx.fillRect(12, 42, 92, 22);
        ctx.strokeStyle = "#ffd447";
        ctx.strokeRect(12, 42, 92, 22);
        ctx.font = 'bold 11px "Courier New", monospace';
        ctx.fillStyle = "#ffd447";
        ctx.fillText(`${medal.name}`, 58, 57);
      }

      ctx.restore();
    }
  }

  window.addEventListener("DOMContentLoaded", () => {
    new FlappyArcadeGame();
  });
})();
