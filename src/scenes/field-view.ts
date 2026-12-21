import Phaser from 'phaser';
import { fieldMap, tiles } from '../field/world';
import { dungeonMap } from '../field/dungeon';
import type { Position } from '../field/terrain';

const cell = 16;
const width = tiles[0]!.length * cell;
const height = tiles.length * cell;
const colors: Record<string, number> = {
  base: 0xbba57d, town: 0x956e63, grass: 0x526c4c, forest: 0x324838,
  bridge: 0xb49265, road: 0xa28e68, water: 0x365873, mountain: 0x5c5e6e,
};

export function mountFieldView(parent: HTMLElement, initial: Position, showMap: boolean) {
  let position = initial;
  let overview = showMap;
  let redraw: (() => void) | undefined;

  class FieldScene extends Phaser.Scene {
    create() {
      const ground = this.add.graphics();
      tiles.forEach((row, y) => row.forEach((terrain, x) => {
        ground.fillStyle(colors[terrain] ?? 0x474f43);
        ground.fillRect(x * cell, y * cell, cell, cell);
        ground.lineStyle(1, 0x132018, .16);
        ground.strokeRect(x * cell, y * cell, cell, cell);
        if (terrain === 'forest') {
          ground.fillStyle(0x648063);
          ground.fillTriangle(x * cell + 8, y * cell + 3, x * cell + 3, y * cell + 12, x * cell + 13, y * cell + 12);
        }
      }));
      const labelStyle = { fontSize: '9px', color: '#fff3ca', backgroundColor: '#202a31', padding: { x: 3, y: 1 } };
      this.add.text(fieldMap.start.x * cell - 2, (fieldMap.start.y - 1) * cell + 2, '拠点', labelStyle);
      this.add.text(fieldMap.town.x * cell - 2, (fieldMap.town.y - 1) * cell + 2, '街', labelStyle);
      this.add.text(dungeonMap.entrance.x * cell - 2, (dungeonMap.entrance.y - 1) * cell + 2, '遺跡', labelStyle);
      const hero = this.add.graphics();
      const camera = this.cameras.main;
      camera.setBounds(0, 0, width, height);
      redraw = () => {
        const x = position.x * cell;
        const y = position.y * cell;
        hero.clear();
        hero.fillStyle(0x202d42);
        hero.fillRect(x + 2, y + 2, 12, 12);
        hero.fillStyle(0xffe293);
        hero.fillRect(x + 5, y + 3, 6, 5);
        hero.fillStyle(0x97c7db);
        hero.fillRect(x + 4, y + 8, 8, 5);
        camera.setZoom(overview ? .68 : 1);
        if (overview) camera.centerOn(width / 2, height / 2);
        else camera.centerOn(x + cell / 2, y + cell / 2);
      };
      redraw();
    }
  }

  const game = new Phaser.Game({
    type: Phaser.CANVAS, width: 328, height: 168, parent, scene: FieldScene, pixelArt: true,
    backgroundColor: '#17212a', audio: { noAudio: true },
    input: { keyboard: false, mouse: false, touch: false, gamepad: false },
    scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
  });
  return {
    show(next: Position, showOverview: boolean) {
      position = next;
      overview = showOverview;
      redraw?.();
    },
    destroy() { game.destroy(true); },
  };
}
