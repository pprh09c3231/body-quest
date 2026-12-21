import Phaser from 'phaser';

class BattleView extends Phaser.Scene {
  create() {
    const art = this.add.graphics();
    art.fillStyle(0x192831);
    art.fillRect(0, 0, 240, 120);
    art.fillStyle(0x293a3c);
    art.fillRect(0, 73, 240, 47);
    art.fillStyle(0x304945);
    art.fillEllipse(120, 99, 110, 22);
    art.fillStyle(0x41695c);
    art.fillEllipse(120, 78, 76, 43);
    art.fillStyle(0x6d9d78);
    art.fillEllipse(120, 72, 66, 36);
    art.fillStyle(0xd3e6a9);
    art.fillRect(105, 66, 8, 8);
    art.fillRect(127, 66, 8, 8);
  }
}

export function mountBattleView(parent: HTMLElement) {
  return new Phaser.Game({
    type: Phaser.CANVAS, width: 240, height: 120, parent, scene: BattleView,
    pixelArt: true, audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  });
}
