/**
 * Renvois : un nœud `{ type: 'alias', data: { refId } }` montre ailleurs dans le schéma les sorties d'un bloc ou d'un
 * groupe (son original, `refId`), pour éviter de longs liens en travers du schéma. Il ne calcule rien : chacune de ses
 * sorties porte l'id `<nœud d'origine>::<sortie>` et vaut la sortie d'origine. Pour le calcul, les contrôles et
 * l'origine des champs, un lien qui part d'un renvoi compte comme un lien qui part de l'original (`resolveAliases`).
 */

const SEP = '::';

export const isAlias = (n) => n?.type === 'alias';

/** Id de la sortie d'un renvoi qui reprend la sortie `handle` du nœud `nodeId`. */
export const aliasHandle = (nodeId, handle) => `${nodeId}${SEP}${handle}`;

/** `{ nodeId, handle }` d'une sortie de renvoi, ou `null`. */
export function parseAliasHandle(h) {
  const i = (h ?? '').indexOf(SEP);
  return i < 0 ? null : { nodeId: h.slice(0, i), handle: h.slice(i + SEP.length) };
}

/** Le nœud `nodeId` est-il l'original d'un renvoi vers `refId`, ou l'un de ses nœuds (groupe) ? */
const belongsTo = (byId, refId, nodeId) => {
  const n = byId.get(nodeId);
  return !!n && (n.id === refId || n.parentNode === refId);
};

/**
 * Graphe sans renvois : leurs nœuds retirés, leurs liens repartis de la sortie d'origine. Un lien d'un renvoi dont
 * l'original a disparu est ignoré (le champ qu'il alimentait redevient non mappé).
 */
export function resolveAliases(nodes, edges) {
  if (!nodes.some(isAlias)) return { nodes, edges };
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const out = [];
  for (const e of edges) {
    const alias = byId.get(e.source);
    if (!isAlias(alias)) {
      out.push(e);
      continue;
    }
    const from = parseAliasHandle(e.sourceHandle);
    if (from && belongsTo(byId, alias.data.refId, from.nodeId)) out.push({ ...e, source: from.nodeId, sourceHandle: from.handle });
  }
  return { nodes: nodes.filter((n) => !isAlias(n)), edges: out };
}

/**
 * Sorties que montre un renvoi : `[{ nodeId, handle }]`, ou `null` si son original n'existe plus. Pour un bloc :
 * toutes ses sorties (`outputsOf(node)` : ids de ses sorties). Pour un groupe : celles de ses nœuds qui sortent du
 * groupe (reliées à un nœud extérieur) ou qui sont déjà utilisées par l'un de ses renvois.
 */
export function aliasOutputs(alias, nodes, edges, outputsOf) {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const ref = byId.get(alias.data.refId);
  if (!ref || isAlias(ref)) return null;
  if (ref.type !== 'group') return outputsOf(ref).map((handle) => ({ nodeId: ref.id, handle }));
  const inner = nodes.filter((n) => n.parentNode === ref.id);
  const innerIds = new Set(inner.map((n) => n.id));
  const used = new Set();
  for (const e of edges) {
    if (innerIds.has(e.source) && !innerIds.has(e.target)) used.add(aliasHandle(e.source, e.sourceHandle ?? ''));
    const from = isAlias(byId.get(e.source)) && byId.get(e.source).data.refId === ref.id ? parseAliasHandle(e.sourceHandle) : null;
    if (from && innerIds.has(from.nodeId)) used.add(aliasHandle(from.nodeId, from.handle));
  }
  // Dans l'ordre des nœuds du groupe, puis de leurs sorties.
  return inner.flatMap((n) => outputsOf(n).filter((h) => used.has(aliasHandle(n.id, h))).map((handle) => ({ nodeId: n.id, handle })));
}
