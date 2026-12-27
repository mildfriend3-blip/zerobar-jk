import type { NavigationRouteResult, TurnInstruction } from '../types';

export interface CompactGraph {
  version: string;
  source: string;
  nodeCount: number;
  edgeCount: number;
  categories: string[];
  names: string[];
  nodes: number[];
  edges: Array<[number, number, number, number, number, number, number]>;
}

export function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const dLon = toRad(lon2 - lon1);
  const y = Math.sin(dLon) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(dLon);
  return (toDeg(Math.atan2(y, x)) + 360) % 360;
}

function cardinalDir(deg: number): { en: string; hi: string } {
  const dirs = [
    { en: 'North', hi: 'उत्तर' },
    { en: 'North-East', hi: 'उत्तर-पूर्व' },
    { en: 'East', hi: 'पूर्व' },
    { en: 'South-East', hi: 'दक्षिण-पूर्व' },
    { en: 'South', hi: 'दक्षिण' },
    { en: 'South-West', hi: 'दक्षिण-पश्चिम' },
    { en: 'West', hi: 'पश्चिम' },
    { en: 'North-West', hi: 'उत्तर-पश्चिम' },
  ];
  return dirs[Math.round(deg / 45) % 8];
}

class MinHeap {
  private heap: Array<{ node: number; f: number }> = [];

  get size() {
    return this.heap.length;
  }

  push(node: number, f: number) {
    this.heap.push({ node, f });
    let i = this.heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (this.heap[p].f <= this.heap[i].f) break;
      [this.heap[p], this.heap[i]] = [this.heap[i], this.heap[p]];
      i = p;
    }
  }

  pop(): number | undefined {
    if (this.heap.length === 0) return undefined;
    const top = this.heap[0].node;
    const last = this.heap.pop()!;
    if (this.heap.length > 0) {
      this.heap[0] = last;
      let i = 0;
      const n = this.heap.length;
      while (true) {
        let smallest = i;
        const l = 2 * i + 1;
        const r = 2 * i + 2;
        if (l < n && this.heap[l].f < this.heap[smallest].f) smallest = l;
        if (r < n && this.heap[r].f < this.heap[smallest].f) smallest = r;
        if (smallest === i) break;
        [this.heap[i], this.heap[smallest]] = [this.heap[smallest], this.heap[i]];
        i = smallest;
      }
    }
    return top;
  }
}

/**
 * Memory-efficient CSR A* Routing Engine supporting 2.23M+ nodes / 4.52M+ edges
 * in ~80 MB RAM inside a browser Web Worker.
 */
export class OfflineRouter {
  readonly nodeCount: number;
  readonly edgeCount: number;
  private nodeLatE6: Int32Array;
  private nodeLonE6: Int32Array;
  private adjHead: Uint32Array;
  private edgeTo: Uint32Array;
  private edgeDistM: Uint32Array;
  private edgeMeta: Uint32Array;
  private names: string[];

  private constructor(params: {
    nodeCount: number;
    edgeCount: number;
    nodeLatE6: Int32Array;
    nodeLonE6: Int32Array;
    adjHead: Uint32Array;
    edgeTo: Uint32Array;
    edgeDistM: Uint32Array;
    edgeMeta: Uint32Array;
    names: string[];
  }) {
    this.nodeCount = params.nodeCount;
    this.edgeCount = params.edgeCount;
    this.nodeLatE6 = params.nodeLatE6;
    this.nodeLonE6 = params.nodeLonE6;
    this.adjHead = params.adjHead;
    this.edgeTo = params.edgeTo;
    this.edgeDistM = params.edgeDistM;
    this.edgeMeta = params.edgeMeta;
    this.names = params.names;
  }

  static fromBinaryCsr(buffer: ArrayBuffer): OfflineRouter {
    const view = new DataView(buffer);
    const magic = String.fromCharCode(
      view.getUint8(0),
      view.getUint8(1),
      view.getUint8(2),
      view.getUint8(3)
    );
    if (magic !== 'ZBJK') {
      throw new Error('Invalid routing graph binary header.');
    }

    const N = view.getUint32(8, true);
    const E = view.getUint32(12, true);
    const namesLen = view.getUint32(16, true);
    let offset = 24;

    const nodeLatE6 = new Int32Array(buffer, offset, N);
    offset += N * 4;
    const nodeLonE6 = new Int32Array(buffer, offset, N);
    offset += N * 4;
    const adjHead = new Uint32Array(buffer, offset, N + 1);
    offset += (N + 1) * 4;
    const edgeTo = new Uint32Array(buffer, offset, E);
    offset += E * 4;
    const edgeDistM = new Uint32Array(buffer, offset, E);
    offset += E * 4;
    const edgeMeta = new Uint32Array(buffer, offset, E);
    offset += E * 4;

    const namesBytes = new Uint8Array(buffer, offset, namesLen);
    const names = JSON.parse(new TextDecoder().decode(namesBytes)) as string[];

    return new OfflineRouter({
      nodeCount: N,
      edgeCount: E,
      nodeLatE6,
      nodeLonE6,
      adjHead,
      edgeTo,
      edgeDistM,
      edgeMeta,
      names,
    });
  }

  static fromCompactJson(graph: CompactGraph): OfflineRouter {
    const N = graph.nodeCount;
    const E = graph.edges.length;
    const nodeLatE6 = new Int32Array(N);
    const nodeLonE6 = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      nodeLatE6[i] = graph.nodes[i * 2];
      nodeLonE6[i] = graph.nodes[i * 2 + 1];
    }

    const degrees = new Uint32Array(N);
    for (let i = 0; i < E; i++) degrees[graph.edges[i][0]]++;
    const adjHead = new Uint32Array(N + 1);
    for (let i = 0; i < N; i++) adjHead[i + 1] = adjHead[i] + degrees[i];

    const writePos = new Uint32Array(adjHead);
    const edgeTo = new Uint32Array(E);
    const edgeDistM = new Uint32Array(E);
    const edgeMeta = new Uint32Array(E);

    for (let i = 0; i < E; i++) {
      const [from, to, distM, speedKmh, flags, _catIdx, nameIdx] = graph.edges[i];
      const pos = writePos[from]++;
      edgeTo[pos] = to;
      edgeDistM[pos] = distM;
      const spd = Math.min(255, Math.max(1, Math.round(speedKmh || 25)));
      edgeMeta[pos] = ((nameIdx & 0xfffff) << 12) | ((flags & 0xf) << 8) | (spd & 0xff);
    }

    return new OfflineRouter({
      nodeCount: N,
      edgeCount: E,
      nodeLatE6,
      nodeLonE6,
      adjHead,
      edgeTo,
      edgeDistM,
      edgeMeta,
      names: graph.names,
    });
  }

  private getNodeLatLng(id: number): [number, number] {
    return [this.nodeLatE6[id] / 1e6, this.nodeLonE6[id] / 1e6];
  }

  private findNearestNode(lat: number, lon: number, modeBit: number): number {
    let bestId = -1;
    let bestDist = Infinity;

    for (let i = 0; i < this.nodeCount; i++) {
      const start = this.adjHead[i];
      const end = this.adjHead[i + 1];
      if (start === end) continue;

      let accessible = false;
      for (let eIdx = start; eIdx < end; eIdx++) {
        const flags = (this.edgeMeta[eIdx] >>> 8) & 0xf;
        if ((flags & modeBit) !== 0) {
          accessible = true;
          break;
        }
      }
      if (!accessible) continue;

      const nLat = this.nodeLatE6[i] / 1e6;
      const nLon = this.nodeLonE6[i] / 1e6;
      const dLat = nLat - lat;
      const dLon = (nLon - lon) * 0.84;
      const d2 = dLat * dLat + dLon * dLon;
      if (d2 < bestDist) {
        bestDist = d2;
        bestId = i;
      }
    }

    return bestId;
  }

  route(
    startLat: number,
    startLon: number,
    endLat: number,
    endLon: number,
    mode: 'vehicle' | 'pedestrian'
  ): NavigationRouteResult {
    const modeBit = mode === 'vehicle' ? 1 : 2;
    const startNode = this.findNearestNode(startLat, startLon, modeBit);
    const goalNode = this.findNearestNode(endLat, endLon, modeBit);

    if (startNode < 0 || goalNode < 0) {
      throw new Error('Could not snap coordinates to local Jammu & Kashmir road graph.');
    }

    const [goalLat, goalLon] = this.getNodeLatLng(goalNode);
    const maxSpeedMs = mode === 'vehicle' ? 70 / 3.6 : 5 / 3.6;

    // Sparse maps instead of huge dense typed arrays for instant A* startup on 2.23M nodes
    const gScore = new Map<number, number>([[startNode, 0]]);
    const cameFrom = new Map<number, number>();
    const cameEdgeName = new Map<number, number>();
    const cameEdgeDist = new Map<number, number>();
    const closed = new Set<number>();

    const open = new MinHeap();
    const [sLat, sLon] = this.getNodeLatLng(startNode);
    open.push(startNode, haversineMeters(sLat, sLon, goalLat, goalLon) / maxSpeedMs);

    let found = false;
    let iterations = 0;
    const maxIterations = 350000;

    while (open.size > 0 && iterations < maxIterations) {
      iterations++;
      const current = open.pop()!;
      if (current === goalNode) {
        found = true;
        break;
      }
      if (closed.has(current)) continue;
      closed.add(current);

      const curG = gScore.get(current) ?? Infinity;
      const start = this.adjHead[current];
      const end = this.adjHead[current + 1];

      for (let eIdx = start; eIdx < end; eIdx++) {
        const meta = this.edgeMeta[eIdx];
        const flags = (meta >>> 8) & 0xf;
        if ((flags & modeBit) === 0) continue;

        const to = this.edgeTo[eIdx];
        if (closed.has(to)) continue;

        const distM = this.edgeDistM[eIdx];
        const speedKmh = meta & 0xff;
        const speedMs = mode === 'pedestrian' ? 5 / 3.6 : Math.max(2, speedKmh / 3.6);
        const stepCost = distM / speedMs;
        const tentativeG = curG + stepCost;

        if (tentativeG < (gScore.get(to) ?? Infinity)) {
          cameFrom.set(to, current);
          cameEdgeName.set(to, (meta >>> 12) & 0xfffff);
          cameEdgeDist.set(to, distM);
          gScore.set(to, tentativeG);

          const [nLat, nLon] = this.getNodeLatLng(to);
          const h = haversineMeters(nLat, nLon, goalLat, goalLon) / maxSpeedMs;
          open.push(to, tentativeG + h);
        }
      }
    }

    if (!found) {
      throw new Error(
        'No connected road path found between these points in the downloaded local graph.'
      );
    }

    const nodePath: number[] = [];
    const segNames: number[] = [];
    const segDists: number[] = [];
    let cur: number | undefined = goalNode;
    while (cur !== undefined) {
      nodePath.push(cur);
      if (cur !== startNode) {
        segNames.push(cameEdgeName.get(cur) ?? 0);
        segDists.push(cameEdgeDist.get(cur) ?? 0);
      }
      cur = cameFrom.get(cur);
    }
    nodePath.reverse();
    segNames.reverse();
    segDists.reverse();

    const coordinates: Array<[number, number]> = [[startLon, startLat]];
    for (const nid of nodePath) {
      const [lat, lon] = this.getNodeLatLng(nid);
      coordinates.push([lon, lat]);
    }
    coordinates.push([endLon, endLat]);

    const totalDistanceM = segDists.reduce((acc, d) => acc + d, 0);
    const totalDurationMins = Math.max(1, Math.round((gScore.get(goalNode) ?? 60) / 60));
    const instructions = this.buildTurnInstructions(nodePath, segNames, segDists);

    return {
      mode,
      total_distance_m: Math.round(totalDistanceM),
      estimated_duration_mins: totalDurationMins,
      coordinates,
      instructions,
      source: 'local_astar_osm_graph',
    };
  }

  private buildTurnInstructions(
    nodePath: number[],
    segNames: number[],
    segDists: number[]
  ): TurnInstruction[] {
    if (nodePath.length < 2) {
      const [lat, lng] = this.getNodeLatLng(nodePath[0]);
      return [
        {
          index: 0,
          instruction_en: 'Arrive at destination',
          instruction_hi: 'आप अपने गंतव्य पर पहुंच गए हैं',
          instruction_dogri: 'तुस अपनी मंजिल पर पुज्जी गे ओ',
          distance_m: 0,
          road_name: 'Destination',
          lat,
          lng,
          maneuver: 'arrive',
        },
      ];
    }

    const instructions: TurnInstruction[] = [];
    const [lat0, lon0] = this.getNodeLatLng(nodePath[0]);
    const [lat1, lon1] = this.getNodeLatLng(nodePath[1]);
    const startDir = cardinalDir(bearingDeg(lat0, lon0, lat1, lon1));
    let activeRoad = this.names[segNames[0]] || 'Local Road';
    let accumDist = segDists[0];

    instructions.push({
      index: 0,
      instruction_en: `Head ${startDir.en} on ${activeRoad}`,
      instruction_hi: `${startDir.hi} दिशा में ${activeRoad} पर चलें`,
      instruction_dogri: `${startDir.hi} तरफ ${activeRoad} पर चलो`,
      distance_m: Math.round(accumDist),
      road_name: activeRoad,
      lat: lat0,
      lng: lon0,
      maneuver: 'depart',
    });

    for (let i = 1; i < segDists.length; i++) {
      const [pLat, pLon] = this.getNodeLatLng(nodePath[i - 1]);
      const [cLat, cLon] = this.getNodeLatLng(nodePath[i]);
      const [nLat, nLon] = this.getNodeLatLng(nodePath[i + 1]);
      const b1 = bearingDeg(pLat, pLon, cLat, cLon);
      const b2 = bearingDeg(cLat, cLon, nLat, nLon);
      let delta = b2 - b1;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;

      const roadName = this.names[segNames[i]] || 'Road';
      const significantTurn = Math.abs(delta) >= 38;
      const roadChanged = roadName !== 'Road' && roadName !== activeRoad && Math.abs(delta) >= 20;

      if (significantTurn || roadChanged) {
        instructions[instructions.length - 1].distance_m = Math.round(accumDist);
        accumDist = segDists[i];
        activeRoad = roadName;

        let maneuver: TurnInstruction['maneuver'] = 'straight';
        let enAct = 'Continue straight';
        let hiAct = 'सीधे आगे चलें';
        let dogriAct = 'सिद्दा अग्गें चलो';

        if (delta >= 55) {
          maneuver = 'right';
          enAct = 'Turn right';
          hiAct = 'दाएं मुड़ें';
          dogriAct = 'सज्जे मुड़ो';
        } else if (delta >= 25) {
          maneuver = 'slight_right';
          enAct = 'Keep right';
          hiAct = 'हल्का दाएं रहें';
          dogriAct = 'थोड़ा सज्जे रौह्';
        } else if (delta <= -55) {
          maneuver = 'left';
          enAct = 'Turn left';
          hiAct = 'बाएं मुड़ें';
          dogriAct = 'खब्बे मुड़ो';
        } else if (delta <= -25) {
          maneuver = 'slight_left';
          enAct = 'Keep left';
          hiAct = 'हल्का बाएं रहें';
          dogriAct = 'थोड़ा खब्बे रौह्';
        }

        instructions.push({
          index: instructions.length,
          instruction_en: `${enAct} onto ${roadName}`,
          instruction_hi: `${roadName} पर ${hiAct}`,
          instruction_dogri: `${roadName} पर ${dogriAct}`,
          distance_m: Math.round(accumDist),
          road_name: roadName,
          lat: cLat,
          lng: cLon,
          maneuver,
        });
      } else {
        accumDist += segDists[i];
      }
    }

    instructions[instructions.length - 1].distance_m = Math.round(accumDist);
    const [endLat, endLon] = this.getNodeLatLng(nodePath[nodePath.length - 1]);
    instructions.push({
      index: instructions.length,
      instruction_en: 'You have arrived at your destination',
      instruction_hi: 'आप अपने गंतव्य पर पहुंच गए हैं',
      instruction_dogri: 'तुस अपनी मंजिल पर पुज्जी गे ओ',
      distance_m: 0,
      road_name: 'Destination',
      lat: endLat,
      lng: endLon,
      maneuver: 'arrive',
    });

    return instructions;
  }
}
