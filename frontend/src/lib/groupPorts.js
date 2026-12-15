import { resolveAliases } from './aliases';

/**
 * Entrées et sorties d'un groupe (`data.ports: { in: [{ id, label }], out: [{ id, label }] }`), à la manière des
 * groupes de nœuds de Blender : un lien qui entre dans le groupe passe par une entrée posée sur son bord gauche, un lien
 * qui en sort par une sortie posée sur son bord droit. Chaque entrée ou sortie a deux sockets, l'un à l'extérieur du
 * cadre, l'autre à l'intérieur :
 * - entrée : `in:<id>` (extérieur, reçoit un lien) et `in:<id>:inner` (intérieur, alimente des nœuds du groupe) ;
 * - sortie : `out:<id>:inner` (intérieur, reçoit un lien) et `out:<id>` (extérieur, alimente des nœuds hors du groupe).
 * Ce ne sont que des relais : pour le calcul, les contrôles et l'origine des champs, les liens qui les traversent sont
 * remplacés par des liens directs (`resolvePorts`).
 */

export const portHandle = {
  inOuter: (id) => `in:${id}`,
  inInner: (id) => `in:${id}:inner`,
  outInner: (id) => `out:${id}:inner`,
  outOuter: (id) => `out:${id}`,
};

/** `{ dir: 'in' | 'out', id, inner }` d'un socket d'entrée ou de sortie de groupe, ou `null`. */
export function parsePortHandle(h) {
  const m = /^(in|out):([^:]+)(:inner)?$/.exec(h ?? '');
  return m ? { dir: m[1], id: m[2], inner: !!m[3] } : null;
}

export const portsOf = (group) => ({ in: group?.data?.ports?.in ?? [], out: group?.data?.ports?.out ?? [] });

/** Le socket `handle` du groupe `node` est-il une entrée ou une sortie qui existe ? Renvoie `{ dir, id, inner, port }`. */
export function groupPort(node, handle) {
  if (node?.type !== 'group') return null;
  const p = parsePortHandle(handle);
  const port = p && portsOf(node)[p.dir].find((x) => x.id === p.id);
  return port ? { ...p, port } : null;
}

/** Côté du socket : `source` (un lien en part) ou `target` (un lien y arrive). */
export const portSide = (p) => ((p.dir === 'in') === p.inner ? 'source' : 'target');

/** Socket qui, de l'autre côté du cadre, alimente un socket de départ d'entrée ou de sortie. */
export const feederHandle = (p) => (p.dir === 'in' ? portHandle.inOuter(p.id) : portHandle.outInner(p.id));

/**
 * Remonte une valeur à travers les entrées et sorties de groupe jusqu'au socket qui la produit vraiment :
 * `{ nodeId, handle }`, ou `null` si la chaîne est interrompue (relais non alimenté). `only` : ids des groupes
 * traversables (par défaut tous).
 */
export function realSource(byId, incoming, nodeId, handle, only = null, depth = 0) {
  const p = groupPort(byId.get(nodeId), handle);
  if (!p || (only && !only.has(nodeId))) return { nodeId, handle };
  if (portSide(p) !== 'source' || depth > 50) return null;
  const e = incoming.get(`${nodeId}:${feederHandle(p)}`);
  return e ? realSource(byId, incoming, e.source, e.sourceHandle, only, depth + 1) : null;
}

/** Premier relais non alimenté en remontant depuis le socket `handle` du groupe `nodeId` : `{ groupId, dir, label }`. */
function unfedPort(byId, incoming, nodeId, handle, depth = 0) {
  const p = groupPort(byId.get(nodeId), handle);
  const e = p && depth <= 50 && incoming.get(`${nodeId}:${feederHandle(p)}`);
  if (e && groupPort(byId.get(e.source), e.sourceHandle)) return unfedPort(byId, incoming, e.source, e.sourceHandle, depth + 1);
  return { groupId: nodeId, dir: p?.dir ?? 'in', label: p?.port.label ?? '' };
}

/**
 * Graphe sans relais : les liens qui arrivent sur un relais disparaissent, ceux qui en partent repartent de la vraie
 * source. `broken` : les entrées (de nœud ou de cible) qu'alimente une entrée ou une sortie de groupe que rien
 * n'alimente, `[{ target, targetHandle, groupId, dir, label }]` (`label` : nom du relais non alimenté).
 */
export function resolvePorts(nodes, edges) {
  if (!nodes.some((n) => n.type === 'group' && (portsOf(n).in.length || portsOf(n).out.length))) return { nodes, edges, broken: [] };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map(edges.map((e) => [`${e.target}:${e.targetHandle}`, e]));
  const out = [];
  const broken = [];
  for (const e of edges) {
    if (groupPort(byId.get(e.target), e.targetHandle)) continue;
    const from = realSource(byId, incoming, e.source, e.sourceHandle);
    if (from) out.push(from.nodeId === e.source && from.handle === e.sourceHandle ? e : { ...e, source: from.nodeId, sourceHandle: from.handle });
    else broken.push({ target: e.target, targetHandle: e.targetHandle, ...unfedPort(byId, incoming, e.source, e.sourceHandle) });
  }
  return { nodes, edges: out, broken };
}

/**
 * Liens directs qui remplacent les relais des groupes `groupIds` (ou seulement le relais `portId`) quand on les retire :
 * `{ remove, add }`. Ce qui passait par eux reste relié.
 */
export function bypassPorts(nodes, edges, groupIds, portId = null) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map(edges.map((e) => [`${e.target}:${e.targetHandle}`, e]));
  const only = new Set(groupIds);
  const touches = (nodeId, handle) => {
    const p = only.has(nodeId) && groupPort(byId.get(nodeId), handle);
    return !!p && (!portId || p.id === portId);
  };
  const remove = edges.filter((e) => touches(e.source, e.sourceHandle) || touches(e.target, e.targetHandle));
  const add = [];
  for (const e of edges) {
    if (!touches(e.source, e.sourceHandle) || touches(e.target, e.targetHandle)) continue;
    const from = realSource(byId, incoming, e.source, e.sourceHandle, only);
    if (from && !touches(from.nodeId, from.handle)) add.push({ source: from.nodeId, sourceHandle: from.handle, target: e.target, targetHandle: e.targetHandle });
  }
  return { remove, add };
}

/**
 * Liens pour chercher les boucles : chaque relais devient un nœud à part (`<groupe>#<id>`), traversé par la valeur,
 * pour qu'un groupe dont une entrée et une sortie ne se touchent pas ne soit pas pris pour une boucle.
 */
export function cycleEdges(nodes, edges) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const node = (nodeId, handle) => {
    const p = groupPort(byId.get(nodeId), handle);
    return p ? `${nodeId}#${p.dir}:${p.id}` : nodeId;
  };
  return edges.map((e) => ({ ...e, source: node(e.source, e.sourceHandle), target: node(e.target, e.targetHandle) }));
}

/** Graphe de calcul : sans renvois ni relais de groupe. */
export function resolveRelays(nodes, edges) {
  const a = resolveAliases(nodes, edges);
  return resolvePorts(a.nodes, a.edges);
}
