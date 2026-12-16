import Phaser from 'phaser';

class Preview extends Phaser.Scene {
  create() {
    const tiles = this.add.graphics();
    tiles.fillStyle(0x192b33);
    tiles.fillRect(0, 0, 320, 180);
    tiles.fillStyle(0x28433e);
    tiles.fillRect(0, 66, 320, 114);
    tiles.fillStyle(0x727957);
    tiles.fillRect(148, 66, 24, 114);
    tiles.fillStyle(0xb3a376);
    tiles.fillRect(150, 70, 20, 10);
    tiles.fillStyle(0xc7d1ce);
    tiles.fillRect(154, 110, 12, 12);
    tiles.fillStyle(0x706957);
    tiles.fillRect(154, 122, 12, 8);
  }
}

export function mountPreview(parent: HTMLElement): Phaser.Game {
  return new Phaser.Game({
    type: Phaser.CANVAS,
    width: 320,
    height: 180,
    parent,
    scene: Preview,
    pixelArt: true,
    audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  });
}
