const LOW_HZ = 60;
const HIGH_HZ = 6000;
const COLUMNS_PER_SECOND = 25;
const COLORS = [
  [16, 19, 38], [69, 38, 133], [163, 51, 123], [245, 123, 68], [255, 243, 163],
];

class Spectrogram {
  constructor(plot, description) {
    plot.append(document.querySelector('#spectrogram').content.cloneNode(true));
    this.canvas = plot.querySelector('canvas');
    this.canvas.setAttribute('aria-label', description);
    this.context = this.canvas.getContext('2d', { alpha: false });
    this.column = this.context.createImageData(1, this.canvas.height);
    this.frequencies = Array.from({ length: this.canvas.height }, (_, row) => {
      return HIGH_HZ * (LOW_HZ / HIGH_HZ) ** (row / (this.canvas.height - 1));
    });

    const axis = plot.querySelector('.frequency-axis');
    for (const frequency of [6000, 3000, 1000, 500, 200, 100, 60]) {
      const label = document.createElement('span');
      label.textContent = frequency >= 1000 ? `${frequency / 1000} kHz` : `${frequency} Hz`;
      label.style.top = `${100 * Math.log(HIGH_HZ / frequency) / Math.log(HIGH_HZ / LOW_HZ)}%`;
      axis.append(label);
    }
    this.clear();
  }

  clear() {
    this.context.fillStyle = '#101326';
    this.context.fillRect(0, 0, this.canvas.width, this.canvas.height);
  }

  draw(spectrum, hzPerBin, elapsedColumns) {
    const { width, height } = this.canvas;
    if (elapsedColumns < width) {
      this.context.drawImage(this.canvas, elapsedColumns, 0, width - elapsedColumns, height,
        0, 0, width - elapsedColumns, height);
      this.context.fillRect(width - elapsedColumns, 0, elapsedColumns, height);
    } else {
      this.clear();
    }

    for (let row = 0; row < height; row++) {
      const bin = this.frequencies[row] / hzPerBin;
      const index = Math.floor(bin);
      // Interpolate in dB. Silence and frequencies above Nyquist use the floor color.
      const lower = Math.max(-90, spectrum[index] ?? -90);
      const upper = Math.max(-90, spectrum[index + 1] ?? -90);
      const level = lower + (upper - lower) * (bin - index);
      const color = Math.min(4, Math.max(0, (level + 90) / 70 * 4));
      const stop = Math.min(3, Math.floor(color));
      const offset = row * 4;
      for (let channel = 0; channel < 3; channel++) {
        this.column.data[offset + channel] = COLORS[stop][channel]
          + (COLORS[stop + 1][channel] - COLORS[stop][channel]) * (color - stop);
      }
      this.column.data[offset + 3] = 255;
    }
    // Small frame-rate gaps repeat the latest sample. Longer gaps stay visible.
    for (let x = width - Math.min(elapsedColumns, 2); x < width; x++) {
      this.context.putImageData(this.column, x, 0);
    }
  }
}

class HerView {
  input = document.querySelector('#reference');
  remove = document.querySelector('#remove');
  status = document.querySelector('#file-status');
  plot = new Spectrogram(document.querySelector('#her-title + .plot'),
    'Reference spectrogram. Last eight seconds from left to right, 60 hertz to 6 kilohertz from bottom to top.');
}

class YouView {
  allow = document.querySelector('#microphone');
  status = document.querySelector('#mic-status');
  plot = new Spectrogram(document.querySelector('#you-title + .plot'),
    'Microphone spectrogram. Last eight seconds from left to right, 60 hertz to 6 kilohertz from bottom to top.');
}

class TaskBarView {
  play = document.querySelector('#play');
  back = document.querySelector('#back');
  forward = document.querySelector('#forward');
  position = document.querySelector('#position');
  status = document.querySelector('#play-status');

  update(model) {
    this.play.textContent = model.playing ? 'Pause' : 'Start';
    this.play.disabled = !model.ready || !model.stream;
    this.back.disabled = !model.ready;
    this.forward.disabled = !model.ready;
    const position = `${this.formatTime(model.audio.currentTime)} / ${this.formatTime(model.audio.duration)}`;
    if (this.position.textContent !== position) this.position.textContent = position;
  }

  formatTime(time) {
    const seconds = Number.isFinite(time) ? Math.floor(time) : 0;
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  }
}

class VoiceCompareModel {
  audio = new Audio();
  ready = false;
  playing = false;
  frame = 0;
  lastColumn = null;

  constructor(her, you, toolbar) {
    this.her = her;
    this.you = you;
    this.toolbar = toolbar;
    this.audio.preload = 'auto';
    this.audio.addEventListener('seeked', () => this.toolbar.update(this));
    this.audio.addEventListener('ended', () => this.pause('Reference finished.'));
  }

  getContext() {
    this.context ??= new AudioContext();
    return this.context;
  }

  makeAnalyser(source) {
    const analyser = this.getContext().createAnalyser();
    analyser.fftSize = 4096;
    analyser.smoothingTimeConstant = 0;
    source.connect(analyser);
    return { analyser, values: new Float32Array(analyser.frequencyBinCount) };
  }

  async checkPermission() {
    if (!navigator.mediaDevices?.getUserMedia) return 'unavailable';
    try {
      return (await navigator.permissions.query({ name: 'microphone' })).state;
    } catch {
      return 'prompt';
    }
  }

  async askPermission() {
    const context = this.getContext();
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, autoGainControl: false, noiseSuppression: false },
    });
    try {
      this.micSource = context.createMediaStreamSource(stream);
      this.microphone = this.makeAnalyser(this.micSource);
    } catch (error) {
      stream.getTracks().forEach(track => track.stop());
      throw error;
    }

    this.stream = stream;
    for (const track of stream.getAudioTracks()) {
      track.enabled = false;
      track.addEventListener('ended', () => this.releaseMic('Microphone disconnected. Allow access to reconnect.'));
    }
  }

  releaseMic(message) {
    this.pause();
    this.stream?.getTracks().forEach(track => track.stop());
    this.micSource?.disconnect();
    this.stream = null;
    this.you.allow.disabled = false;
    this.you.status.textContent = message;
    this.toolbar.status.textContent = 'Allow microphone access to start.';
    this.toolbar.update(this);
  }

  clearPlots() {
    this.her.plot.clear();
    this.you.plot.clear();
    this.lastColumn = null;
  }

  renderHer(columns) {
    this.draw(this.her.plot, this.reference, columns);
  }

  renderYou(columns) {
    this.draw(this.you.plot, this.microphone, columns);
  }

  draw(plot, { analyser, values }, columns) {
    analyser.getFloatFrequencyData(values);
    plot.draw(values, this.context.sampleRate / analyser.fftSize, columns);
  }

  tick = () => {
    if (!this.playing) return;
    const column = Math.floor(this.audio.currentTime * COLUMNS_PER_SECOND);
    if (!this.audio.seeking && column !== this.lastColumn) {
      const columns = this.lastColumn === null ? 1 : Math.max(1, column - this.lastColumn);
      this.renderHer(columns);
      this.renderYou(columns);
      this.lastColumn = column;
    }
    this.toolbar.update(this);
    this.frame = requestAnimationFrame(this.tick);
  };

  async start() {
    const context = this.getContext();
    if (!this.reference) {
      const source = context.createMediaElementSource(this.audio);
      this.reference = this.makeAnalyser(source);
      source.connect(context.destination);
    }

    if (this.audio.currentTime >= this.audio.duration) this.seek(0);
    this.playing = true;
    for (const track of this.stream.getAudioTracks()) track.enabled = true;
    this.toolbar.status.textContent = 'Playing reference and comparing microphone input.';
    this.toolbar.update(this);
    await Promise.all([context.resume(), this.audio.play()]);
    if (this.playing) {
      cancelAnimationFrame(this.frame);
      this.tick();
    }
  }

  pause(message = 'Comparison paused.') {
    this.playing = false;
    this.audio.pause();
    this.stream?.getAudioTracks().forEach(track => { track.enabled = false; });
    cancelAnimationFrame(this.frame);
    this.toolbar.status.textContent = message;
    this.toolbar.update(this);
  }

  seek(time) {
    this.audio.currentTime = Math.max(0, Math.min(this.audio.duration, time));
    this.clearPlots();
    this.toolbar.update(this);
  }

  updateReadiness() {
    this.toolbar.update(this);
    this.toolbar.status.textContent = this.ready && this.stream
      ? 'Ready to compare.'
      : 'Add a reference clip and allow microphone access to start.';
  }
}

class HerController {
  constructor(model, view) {
    this.model = model;
    this.view = view;
    view.input.addEventListener('change', () => this.upload());
    view.remove.addEventListener('click', () => this.remove());
  }

  upload() {
    const file = this.view.input.files[0];
    if (!file) return;
    this.remove({ clearInput: false });
    const { audio } = this.model;
    const url = URL.createObjectURL(file);
    this.url = url;
    this.view.remove.disabled = false;
    this.view.status.textContent = 'Loading reference…';
    audio.onloadedmetadata = () => {
      if (this.url !== url) return;
      if (!Number.isFinite(audio.duration) || audio.duration <= 0) {
        audio.onerror();
        return;
      }
      this.model.ready = true;
      this.view.status.textContent = file.name;
      this.model.updateReadiness();
    };
    audio.onerror = () => {
      if (this.url !== url) return;
      this.remove();
      this.view.status.textContent = 'This clip could not be opened. Try a WAV, MP3, or another supported audio file.';
    };
    audio.src = url;
  }

  remove({ clearInput = true } = {}) {
    const { audio } = this.model;
    this.model.ready = false;
    this.model.pause();
    audio.onloadedmetadata = null;
    audio.onerror = null;
    audio.removeAttribute('src');
    audio.load();
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    if (clearInput) this.view.input.value = '';
    this.view.remove.disabled = true;
    this.view.status.textContent = 'No reference loaded.';
    this.model.clearPlots();
    this.model.updateReadiness();
  }
}

class YouController {
  constructor(model, view) {
    this.model = model;
    this.view = view;
    view.allow.addEventListener('click', () => this.allowMic());
  }

  async allowMic() {
    this.view.allow.disabled = true;
    this.view.status.textContent = 'Waiting for microphone access…';
    const permission = await this.model.checkPermission();
    if (permission === 'unavailable') {
      this.view.status.textContent = 'Microphone access requires HTTPS or localhost in a supported browser.';
      this.view.allow.disabled = false;
      return;
    }

    try {
      await this.model.askPermission();
      this.view.status.textContent = 'Microphone ready. It listens during comparison.';
      this.model.updateReadiness();
    } catch (error) {
      this.view.status.textContent = error.name === 'NotAllowedError'
        ? 'Microphone access was blocked. Allow it in your browser settings and try again.'
        : 'The microphone could not be opened. Check that a microphone is connected and available.';
      this.view.allow.disabled = false;
    }
  }
}

class TaskBarController {
  constructor(model, view) {
    this.model = model;
    view.back.addEventListener('click', () => this.back());
    view.forward.addEventListener('click', () => this.forward());
    view.play.addEventListener('click', () => this.model.playing ? this.pause() : this.start());
  }

  back() {
    this.model.seek(this.model.audio.currentTime - 5);
  }

  forward() {
    this.model.seek(this.model.audio.currentTime + 5);
  }

  async start() {
    try {
      await this.model.start();
    } catch (error) {
      if (error.name !== 'AbortError' && this.model.playing) {
        this.model.pause('Playback could not start. Check your audio file and try again.');
      }
    }
  }

  pause() {
    this.model.pause();
  }
}

const her = new HerView();
const you = new YouView();
const toolbar = new TaskBarView();
const model = new VoiceCompareModel(her, you, toolbar);
new HerController(model, her);
new YouController(model, you);
new TaskBarController(model, toolbar);
window.addEventListener('pagehide', () => {
  if (model.stream) model.releaseMic('Allow microphone access to compare again.');
});
