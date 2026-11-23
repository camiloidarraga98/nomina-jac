'use strict';

// Only an explicit choice in this editor supplies a profile portrait.
window.AttendancePhotoEditor = class AttendancePhotoEditor {
  constructor() {
    this.generation = 0;
    this.dialog = $('profilePhotoEditor');
    this.video = $('profileCamera');
    this.preview = $('chosenPhoto');
    $('takeProfilePhoto').onclick = () => this.startCamera();
    $('uploadProfilePhoto').onclick = () => { this.stopCamera(); $('profileFile').click(); };
    for (const input of [$('profileFile'), $('cameraFile')]) {
      input.onchange = () => {
        const file = input.files[0];
        input.value = '';
        if (file) this.readFile(file);
      };
    }
    $('captureProfilePhoto').onclick = () => {
      if (!this.video.videoWidth) return;
      try {
        this.setImage(this.video, this.video.videoWidth, this.video.videoHeight);
      } catch { this.status('No se pudo tomar la foto. Vuelve a intentarlo.'); }
      this.stopCamera();
    };
    $('useProfilePhoto').onclick = () => this.dialog.close('use');
    $('cancelProfilePhoto').onclick = () => this.dialog.close('cancel');
    this.video.onloadeddata = () => { $('captureProfilePhoto').disabled = !this.video.videoWidth; };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.dialog.open) this.stopCamera();
    });
  }
  status(value) { $('profilePhotoStatus').textContent = value; }
  stopCamera() {
    ++this.generation;
    for (const track of this.video.srcObject?.getTracks() || []) track.stop();
    this.video.srcObject = null;
    this.video.hidden = true;
    $('captureProfilePhoto').hidden = true;
    this.preview.hidden = !this.url;
    $('useProfilePhoto').disabled = !this.jpeg;
  }
  clearPreview() {
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
    this.jpeg = null;
    this.preview.removeAttribute('src');
    this.preview.hidden = true;
  }
  pick(person, confirmText) {
    this.stopCamera();
    this.clearPreview();
    this.status('');
    $('profilePhotoPerson').textContent = person;
    $('useProfilePhoto').textContent = confirmText;
    $('useProfilePhoto').disabled = true;
    this.dialog.returnValue = 'cancel';
    this.dialog.showModal();
    return new Promise(resolve => this.dialog.addEventListener('close', () => {
      const choice = this.dialog.returnValue === 'use' ? this.jpeg : null;
      this.stopCamera();
      this.clearPreview();
      $('profilePhotoPerson').textContent = '';
      resolve(choice);
    }, {once: true}));
  }
  async startCamera() {
    this.stopCamera();
    this.status('');
    // The bundled iPad app uses the system camera sheet for a file input.
    if (window.webkit?.messageHandlers?.teamAttendance ||
        (!navigator.mediaDevices?.getUserMedia && 'capture' in $('cameraFile'))) {
      $('cameraFile').click();
      return;
    }
    const generation = this.generation;
    if (!navigator.mediaDevices?.getUserMedia) { this.status('Puedes subir una imagen desde archivo en este dispositivo.'); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({video: {facingMode: {ideal:'user'}}, audio:false});
      if (generation !== this.generation || !this.dialog.open || document.hidden) {
        for (const track of stream.getTracks()) track.stop();
        return;
      }
      this.video.srcObject = stream;
      this.video.hidden = false;
      this.preview.hidden = true;
      $('useProfilePhoto').disabled = true;
      $('captureProfilePhoto').disabled = true;
      $('captureProfilePhoto').hidden = false;
      await this.video.play();
    } catch {
      if (generation !== this.generation) return;
      this.stopCamera();
      this.status('No se pudo abrir la cámara. Revisa su permiso o elige Subir archivo.');
    }
  }
  async readFile(file) {
    this.stopCamera();
    const generation = this.generation;
    if (file.size > 32 * 1024 * 1024 || file.type === 'image/svg+xml') {
      this.status('Elige una fotografía de hasta 32 MB.');
      return;
    }
    this.status('Preparando foto…');
    $('useProfilePhoto').disabled = true;
    const url = URL.createObjectURL(file);
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (!this.dialog.open || generation !== this.generation) return;
      this.setImage(image, image.naturalWidth, image.naturalHeight);
    } catch {
      if (generation === this.generation) {
        this.status('No se pudo leer la imagen. Prueba con una foto JPG o PNG.');
        $('useProfilePhoto').disabled = !this.jpeg;
      }
    } finally { URL.revokeObjectURL(url); }
  }
  setImage(source, width, height) {
    const crop = Math.min(width, height);
    if (!crop) throw Error('empty');
    const canvas = document.createElement('canvas');
    for (const side of [448, 256]) {
      canvas.width = canvas.height = Math.min(crop, side);
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(source, (width-crop)/2, (height-crop)/2, crop, crop, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.65]) {
        const jpeg = canvas.toDataURL('image/jpeg', quality).split(',')[1];
        if (!jpeg || jpeg.length > 4 * Math.ceil(96 * 1024 / 3)) continue;
        this.clearPreview();
        this.jpeg = jpeg;
        this.url = portraitURL(jpeg);
        this.preview.src = this.url;
        this.preview.hidden = false;
        $('useProfilePhoto').disabled = false;
        this.status('');
        return;
      }
    }
    throw Error('size');
  }
};
