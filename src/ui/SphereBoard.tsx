import { useRef, useState, type PointerEvent } from 'react';
import { availableSpheres, describeNode, edges, getNode, memberStats, nodes, quote, regions, sizeLabels, type Action, type Growth } from '../sphere/board';
import { characterTypes } from '../sphere/stats';

const graphEdges = edges.map(([from, to]) => ({ from: getNode(from), to: getNode(to) }));
const mapBounds = { x: -35, y: -45, width: 1510, height: 1120 };
const initialCamera = (id: string) => {
  const node = getNode(id);
  return { x: node.x - 215, y: node.y - 135, width: 430, height: 270 };
};
type Point = { x: number; y: number };
type Camera = Point & { width: number; height: number };

export function SphereBoard({ growth, tp, busy, apply, exit }: {
  growth: Growth;
  tp: number;
  busy: boolean;
  apply: (action: Action, cost: number) => void;
  exit: () => void;
}) {
  const [memberId, setMemberId] = useState(() => Object.keys(growth.members)[0]!);
  const member = growth.members[memberId]!;
  const [selected, setSelected] = useState(() => member.position);
  const [search, setSearch] = useState('');
  const [camera, setCamera] = useState(() => initialCamera(member.position));
  const pointers = useRef(new Map<number, Point>());
  const gesture = useRef<{ target?: string; moved: boolean }>({ moved: false });
  const node = getNode(selected);
  const current = getNode(member.position);
  const stats = memberStats(memberId, growth);
  const visited = new Set(member.visited);
  const unlocked = new Set(growth.unlocked);

  const action = (kind: 'move' | 'activate' | 'unlock'): Action => ({ kind, memberId, nodeId: selected });
  function estimate(candidate: Action) {
    try { return quote(growth, candidate); } catch { return undefined; }
  }
  const move = estimate(action('move'));
  const path = move?.path ? [member.position, ...move.path] : [];
  const unlock = estimate(action('unlock'));
  const activate = estimate(action('activate'));
  const items = node.id === current.id ? availableSpheres(growth, node) : [];
  const query = search.trim().toLowerCase();
  const matches = query ? nodes.filter((entry) => (
    `${describeNode(entry, growth)} ${regions[entry.region]} ${entry.id}`.toLowerCase().includes(query)
  )).slice(0, 18) : [];

  function choose(id: string) {
    setSelected(id);
    setCamera(initialCamera(id));
  }

  function zoom(view: Camera, factor: number) {
    const width = Math.max(135, Math.min(mapBounds.width, view.width * factor));
    const height = view.height * width / view.width;
    return { x: view.x + (view.width - width) / 2, y: view.y + (view.height - height) / 2, width, height };
  }

  function down(event: PointerEvent<SVGSVGElement>) {
    if (!pointers.current.size) {
      gesture.current = {
        target: (event.target as Element).closest('[data-node]')?.getAttribute('data-node') ?? undefined,
        moved: false,
      };
    } else {
      gesture.current.moved = true;
    }
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function drag(event: PointerEvent<SVGSVGElement>) {
    const old = pointers.current.get(event.pointerId);
    if (!old) return;
    const next = { x: event.clientX, y: event.clientY };
    const other = [...pointers.current.entries()].find(([id]) => id !== event.pointerId)?.[1];
    const dx = next.x - old.x;
    const dy = next.y - old.y;
    if (Math.abs(dx) + Math.abs(dy) < 2 && !gesture.current.moved) return;
    gesture.current.moved = true;
    pointers.current.set(event.pointerId, next);
    const { width: viewportWidth, height: viewportHeight } = event.currentTarget.getBoundingClientRect();
    const factor = other
      ? Math.hypot(old.x - other.x, old.y - other.y) / Math.max(1, Math.hypot(next.x - other.x, next.y - other.y))
      : 1;
    setCamera((view) => {
      const scale = Math.max(view.width / viewportWidth, view.height / viewportHeight);
      const translation = scale / (other ? 2 : 1);
      return zoom({ ...view, x: view.x - dx * translation, y: view.y - dy * translation }, factor);
    });
  }

  function end(event: PointerEvent<SVGSVGElement>, cancelled = false) {
    if (!pointers.current.delete(event.pointerId) || pointers.current.size) return;
    if (!cancelled && !gesture.current.moved && gesture.current.target) setSelected(gesture.current.target);
  }

  function confirm(candidate: Action, cost: number, label: string) {
    if (window.confirm(`${label}しますか？ 必要TP ${cost}`)) apply(candidate, cost);
  }

  const button = (candidate: Action, cost: number, label: string) =>
    <button disabled={busy || tp < cost} onClick={() => confirm(candidate, cost, label)}>{label}（{cost} TP）</button>;

  return <section className="sphere-board" aria-label="育成">
    <div className="sphere-tools">
      <h2>スフィア盤</h2>
      <label>キャラ <select value={memberId} onChange={(event) => {
        const next = event.currentTarget.value;
        setMemberId(next);
        choose(growth.members[next]!.position);
      }}>{characterTypes.filter(({ id }) => growth.members[id]).map(({ id, name }) =>
        <option value={id} key={id}>{name}</option>)}</select></label>
      <button onClick={() => choose(member.position)}>現在地</button>
      <button onClick={() => setCamera(mapBounds)}>全体</button>
      <button aria-label="拡大" onClick={() => setCamera((view) => zoom(view, .78))}>＋</button>
      <button aria-label="縮小" onClick={() => setCamera((view) => zoom(view, 1.28))}>−</button>
      <button onClick={exit}>ホームへ</button>
    </div>
    <div className="sphere-content">
      <svg className="sphere-map" viewBox={`${camera.x} ${camera.y} ${camera.width} ${camera.height}`}
        aria-label="共有スフィア盤。ドラッグで移動、ピンチで拡大縮小。"
        onPointerDown={down} onPointerMove={drag} onPointerUp={endEvent => end(endEvent)}
        onPointerCancel={endEvent => end(endEvent, true)}>
        <g className="sphere-edges">{graphEdges.map(({ from, to }) =>
          <line key={`${from.id}/${to.id}`} x1={from.x} y1={from.y} x2={to.x} y2={to.y} />)}</g>
        {path.length > 1 && <polyline className="sphere-route" points={path.map((id) => {
          const point = getNode(id);
          return `${point.x},${point.y}`;
        }).join(' ')} />}
        {nodes.map((entry) => <g key={entry.id} data-node={entry.id}
          transform={`translate(${entry.x} ${entry.y})`}>
          <circle r={8.5} fill="transparent" />
          <circle r={entry.id === member.position ? 6.5 : 4.7}
            className={`sphere-node ${entry.kind} ${visited.has(entry.id) ? 'visited' : ''} ${member.activated[entry.id] ? 'activated' : ''} ${unlocked.has(entry.id) ? 'unlocked' : ''}`} />
          {entry.id === selected && <circle className="sphere-selection" r={8} />}
          {entry.id === member.position && <circle className="sphere-current" r={3} />}
        </g>)}
        {characterTypes.map(({ id, name }) => {
          const start = nodes.find((entry) => entry.region === id)!;
          return <text key={id} className="sphere-region" x={start.x} y={start.y - 15}>{name}</text>;
        })}
      </svg>
      <aside className="sphere-details">
        <label>ノード検索 <input type="search" value={search} onChange={(event) => setSearch(event.currentTarget.value)} /></label>
        {query && <select aria-label="検索結果" value={matches.some(({ id }) => id === selected) ? selected : ''}
          onChange={(event) => { if (event.currentTarget.value) choose(event.currentTarget.value); }}>
          <option value="">{matches.length ? '検索結果を選択' : '該当ノードなし'}</option>
          {matches.map((entry) => <option key={entry.id} value={entry.id}>{describeNode(entry, growth)}・{regions[entry.region]}・{entry.id}</option>)}
        </select>}
        <h3>{describeNode(node, growth)}</h3>
        <p>{regions[node.region]}・{node.id === current.id ? '現在地' : visited.has(node.id) ? '訪問済み' : '未訪問'}</p>
        {member.activated[node.id] && <p>発動済み</p>}
        {path.length > 1 && move && <p>経路 {path.length - 1} ノード・{move.cost} TP</p>}
        {node.id !== current.id && !move && !unlock && <p>現在地から到達できません。</p>}
        {move && button(action('move'), move.cost, '移動')}
        {unlock && button(action('unlock'), unlock.cost, '解除')}
        {activate && button(action('activate'), activate.cost, '発動')}
        {items.map(({ id, stat, size, quantity }) => <div key={id}>
          {button({ kind: 'install', memberId, nodeId: node.id, sphereId: id }, 0,
            `${stat.toUpperCase()}${sizeLabels[size]}を設置（所持${quantity}）`)}
        </div>)}
        <dl className="sphere-stats">{Object.entries(stats).map(([stat, value]) =>
          <div key={stat}><dt>{stat.toUpperCase()}</dt><dd>{value}</dd></div>)}</dl>
      </aside>
    </div>
  </section>;
}
