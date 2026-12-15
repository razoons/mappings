import { isAlias, parseAliasHandle } from './aliases';
import { feederHandle, groupPort, portSide, resolveRelays } from './groupPorts';
import { readDateValue, writeDateValue } from './dateFormats';
import { allFields, findChain, sourceSocketType, targetSocketType } from './fields';
import { t } from './i18n';
import { LIBRARY_OUTPUT, LIBRARY_TABLE, tableOf } from './libraries';
import { bindsOf, isPlainObject, tagList } from './lists';
import { isRootCopy, SOURCE_DOC, TARGET_REPEAT } from './structure';
import { inputsOf, inputSocket, paramsWithDefaults, TRANSFORMS, variadicId } from './transforms';
import { baseOf, coerce, isList, isNumeric, listOf } from './types';

/** Décrit le socket `handleId` d'un nœud (`{ name, type }`), côté sortie (`source`) ou entrée (`target`). */
export function getSocket(node, handleId, side) {
  if (!node || !handleId) return undefined;
  // Renvoi : ses sorties reprennent celles de l'original (type réel : voir outputType).
  if (isAlias(node)) return side === 'source' && parseAliasHandle(handleId) ? { name: parseAliasHandle(handleId).handle, type: 'any' } : undefined;
  // Entrée ou sortie de groupe : un relais, qui prend le type de ce qui y passe (voir outputType).
  if (node.type === 'group') {
    const p = groupPort(node, handleId);
    return p && portSide(p) === side ? { name: p.port.label, type: 'any' } : undefined;
  }
  if (node.type === 'source' || node.type === 'target') {
    if ((node.type === 'source') !== (side === 'source')) return undefined;
    // Le document entier d'une source, ou la cible entière (sockets de leur en-tête).
    if (handleId === SOURCE_DOC) return { name: node.data.label || t('Document', 'Document'), type: 'object' };
    if (handleId === TARGET_REPEAT) return node.type === 'target' ? { name: t('Répéter pour chaque', 'Repeat for each'), type: 'any[]' } : undefined;
    const chain = findChain(node.data.fields, handleId);
    if (!chain) return undefined;
    const field = chain.at(-1);
    return { name: field.name, type: node.type === 'source' ? sourceSocketType(chain) : targetSocketType(field) };
  }
  if (node.type === 'library') {
    if (side !== 'source') return undefined;
    if (handleId === LIBRARY_OUTPUT) return { name: t('Valeurs', 'Values'), type: listOf(node.data.item ?? 'string') };
    if (handleId === LIBRARY_TABLE && node.data.mapped) return { name: t('Table', 'Table'), type: 'object' };
    return undefined;
  }
  const def = TRANSFORMS[node.data.kind];
  const s = side === 'source' ? def?.outputs.find((s) => s.id === handleId) : inputSocket(def, handleId);
  return s && { name: s.label, type: s.type };
}

/**
 * Type réel de la sortie `handle` d'un nœud : le type déclaré, sauf pour une sortie « Tout » qui transmet ses
 * entrées (`passes`) : elle prend le type de ce qui y entre (liens en amont, ou valeur saisie).
 * `getNode(id)` donne un nœud, `incomingOf(nodeId, inputId)` le lien qui arrive sur une entrée.
 */
export function outputType(getNode, incomingOf, nodeId, handle, depth = 0) {
  const node = getNode(nodeId);
  // Renvoi : le type de la sortie d'origine.
  if (isAlias(node)) {
    const from = parseAliasHandle(handle);
    return from && depth <= 50 ? outputType(getNode, incomingOf, from.nodeId, from.handle, depth + 1) : 'any';
  }
  // Relais de groupe : le type de la valeur qui y entre.
  const port = groupPort(node, handle);
  if (port) {
    const e = portSide(port) === 'source' && depth <= 50 && incomingOf(nodeId, feederHandle(port));
    return e ? outputType(getNode, incomingOf, e.source, e.sourceHandle, depth + 1) : 'any';
  }
  const declared = getSocket(node, handle, 'source')?.type;
  const def = node?.type === 'transform' ? TRANSFORMS[node.data.kind] : null;
  // Transcoder : la sortie a le type de la colonne Correspondance de la table reliée.
  if (def?.tableInput) {
    const e = incomingOf(nodeId, def.tableInput);
    const table = e && getNode(e.source);
    return table?.type === 'library' && e.sourceHandle === LIBRARY_TABLE ? (table.data.outItem ?? 'string') : declared;
  }
  const pass = def?.passes?.[handle];
  if (!pass || depth > 50) return declared;
  const override = pass.unless && incomingOf(nodeId, pass.unless);
  if (override) return outputType(getNode, incomingOf, override.source, override.sourceHandle, depth + 1);

  const ids =
    pass.inputs === 'variadic'
      ? inputsOf(def, node, Array.from({ length: 60 }, (_, i) => variadicId(i)).filter((id) => incomingOf(nodeId, id))).map((i) => i.id)
      : pass.inputs;
  const types = ids
    .map((id) => {
      const e = incomingOf(nodeId, id);
      if (e) return outputType(getNode, incomingOf, e.source, e.sourceHandle, depth + 1);
      const declaredIn = inputSocket(def, id)?.type;
      if (declaredIn && declaredIn !== 'any' && declaredIn !== 'any[]') return declaredIn;
      return literalType(node.data.values?.[id] ?? inputSocket(def, id)?.default);
    })
    .filter(Boolean);
  if (!types.length) return declared;
  if (pass.as === 'list') return listOf(commonType(types.map(baseOf)));
  if (pass.as === 'item') return baseOf(commonType(types));
  return commonType(types);
}

/** Type d'une valeur saisie dans une entrée « Tout » (`null` si vide : elle ne compte pas). */
function literalType(v) {
  if (v === undefined || v === null || v === '') return null;
  const s = String(v).trim();
  if (/^-?\d+$/.test(s)) return 'integer';
  if (s !== '' && !Number.isNaN(Number(s))) return 'number';
  if (/^(true|false)$/i.test(s)) return 'boolean';
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return 'date';
  return 'string';
}

/** Type commun : identique partout, « Nombre » pour un mélange d'entiers et de nombres, « Texte » si l'un est un texte, sinon « Tout ». */
function commonType(types) {
  if (types.every((t) => t === types[0])) return types[0];
  const list = types.every(isList);
  if (!list && types.some(isList)) return 'any';
  // Mélange : des nombres restent un nombre ; avec un texte, la sortie peut être un texte (le cas le plus strict).
  const bases = types.map(baseOf);
  const base = bases.every(isNumeric) ? 'number' : bases.includes('any') ? 'any' : bases.includes('string') ? 'string' : 'any';
  return list ? listOf(base) : base;
}

const inKey = (nodeId, handle) => `${nodeId}:${handle}`;

/**
 * Contexte d'évaluation (`scope`) : éléments de tableaux source « en cours » (clé `nœud:champ`),
 * plus l'élément de l'itération la plus proche.
 */
const ROOT_SCOPE = { id: 0, binds: new Map() };

/**
 * Évalue le graphe. Renvoie :
 * - `outputs` : valeurs des sorties hors itération, par nœud ;
 * - `targets` : pour chaque cible, le document produit (`value`) et la 1re valeur de chaque champ (`preview`).
 * `dataFiles` (nœud source → document) : données qui remplacent les valeurs du modèle de données d'une source.
 */
export function evaluateGraph(allNodes, allEdges, dataFiles = new Map()) {
  // Les renvois ne calculent rien : leurs liens partent de l'original.
  const { nodes, edges } = resolveRelays(allNodes, allEdges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const incoming = new Map(edges.map((e) => [inKey(e.target, e.targetHandle), e]));
  const samples = new Map();
  /** Ids des entrées reliées de chaque nœud. */
  const linkedInputs = new Map();
  for (const e of edges) linkedInputs.set(e.target, [...(linkedInputs.get(e.target) ?? []), e.targetHandle]);
  const connectedInputs = (nodeId) => linkedInputs.get(nodeId) ?? [];
  const memo = new Map();
  const visiting = new Set();
  let scopeSeq = 0;

  const extend = (scope, binds, item, index) => {
    const next = new Map(scope.binds);
    for (const [k, v] of Object.entries(binds ?? {})) next.set(k, v);
    return { id: ++scopeSeq, binds: next, current: { item, index } };
  };

  const upstream = (nodeId, handle, scope) => {
    const e = incoming.get(inKey(nodeId, handle));
    return e ? { connected: true, value: valueOf(e.source, e.sourceHandle ?? '', scope) } : { connected: false, value: undefined };
  };

  function valueOf(nodeId, handle, scope) {
    const node = byId.get(nodeId);
    if (node?.type === 'source') return readSource(node, handle, scope);
    if (node?.type === 'transform') return outputsOf(node, scope)[handle];
    if (node?.type === 'library') return libraryOutputs(node)[handle];
    return undefined;
  }

  const libraryOutputs = (node) => ({
    [LIBRARY_OUTPUT]: coerce(node.data.values ?? [], listOf(node.data.item ?? 'string')),
    ...(node.data.mapped && { [LIBRARY_TABLE]: tableOf(node.data) }),
  });

  function sampleOf(node) {
    if (dataFiles.has(node.id)) return dataFiles.get(node.id);
    if (!samples.has(node.id)) {
      let parsed = {};
      try {
        parsed = JSON.parse(node.data.sample || '{}');
      } catch {
        /* modèle de données invalide : signalé dans le nœud */
      }
      samples.set(node.id, parsed);
    }
    return samples.get(node.id);
  }

  /** Parcourt le chemin ; chaque tableau non lié multiplie les valeurs (projection aplatie). */
  function collect(v, segs, binds, key) {
    if (!segs.length) return { entries: [{ value: v, binds }], list: false };
    const [seg, ...rest] = segs;
    const child = isPlainObject(v) ? v[seg.name] : undefined;
    if (seg.type !== 'array') return collect(child, rest, binds, key);
    const arr = Array.isArray(child) ? child : [];
    return { list: true, entries: arr.flatMap((item) => collect(item, rest, { ...binds, [key(seg)]: item }, key).entries) };
  }

  function readSource(node, handle, scope) {
    if (handle === SOURCE_DOC) return sampleOf(node);
    const chain = findChain(node.data.fields, handle);
    if (!chain) return undefined;
    const key = (f) => `${node.id}:${f.id}`;
    // On repart de l'élément lié le plus profond (le champ lui-même exclu : un tableau demandé reste une liste).
    let root = sampleOf(node);
    let start = 0;
    for (let k = chain.length - 2; k >= 0; k--) {
      if (chain[k].type === 'array' && scope.binds.has(key(chain[k]))) {
        root = scope.binds.get(key(chain[k]));
        start = k + 1;
        break;
      }
    }
    const { entries, list } = collect(root, chain.slice(start), {}, key);
    const base = baseOf(sourceSocketType(chain));
    // Un texte écrit dans le format de date du champ devient une date.
    const field = chain.at(-1);
    // Valeur absente : reste absente (les nœuds la convertissent eux-mêmes, la cible la laisse absente).
    if (!list) return entries[0]?.value == null ? null : coerce(readDateValue(field, entries[0].value), base);
    // Liste absente (et non vide) : absente aussi, quand seul le champ lui-même est une liste.
    const rest = chain.slice(start);
    if (rest.slice(0, -1).every((f) => f.type !== 'array')) {
      const raw = rest.reduce((v, f) => (isPlainObject(v) ? v[f.name] : undefined), root);
      if (raw == null) return null;
    }
    return coerce(
      tagList(
        entries.map((e) => readDateValue(field, e.value)),
        entries.map((e) => e.binds),
      ),
      listOf(base),
    );
  }

  function outputsOf(node, scope) {
    const memoKey = `${node.id}|${scope.id}`;
    const hit = memo.get(memoKey);
    if (hit) return hit;
    const def = TRANSFORMS[node.data.kind];
    if (!def || visiting.has(memoKey)) return {};
    visiting.add(memoKey);

    const inline = (s) => node.data.values[s.id] ?? s.default ?? '';
    const inputs = inputsOf(def, node, connectedInputs(node.id));
    const direct = inputs.filter((i) => !i.perItem);
    const raw = {};
    for (const inp of direct) {
      const up = upstream(node.id, inp.id, scope);
      raw[inp.id] = up.connected ? up.value : inline(inp);
    }

    const ctx = {
      connected: (id) => incoming.has(inKey(node.id, id)),
      current: scope.current,
      item: (id, list, index) => {
        const inp = inputs.find((s) => s.id === id);
        const up = upstream(node.id, id, extend(scope, bindsOf(list)?.[index], list[index], index));
        return coerce(up.connected ? up.value : inline(inp), inp.type);
      },
    };

    const params = paramsWithDefaults(def, node.data.params);
    // Une liste branchée sur une entrée simple : le nœud est appliqué à chaque élément.
    const vectorized = def.list ? [] : direct.filter((i) => !isList(i.type) && Array.isArray(raw[i.id]));
    const result = {};
    try {
      if (vectorized.length) {
        const lists = vectorized.map((i) => raw[i.id]);
        const len = Math.max(...lists.map((l) => l.length));
        const driver = lists.find((l) => l.length === len && bindsOf(l));
        const columns = def.outputs.map(() => []);
        for (let k = 0; k < len; k++) {
          const args = {};
          for (const inp of direct) {
            const v = vectorized.includes(inp) ? raw[inp.id][k] : raw[inp.id];
            args[inp.id] = coerce(v, inp.type);
          }
          const r = def.compute(args, params, ctx);
          def.outputs.forEach((o, j) => columns[j].push(coerce(r[o.id], o.type)));
        }
        def.outputs.forEach((o, j) => (result[o.id] = tagList(columns[j], driver && bindsOf(driver))));
      } else {
        const args = Object.fromEntries(direct.map((i) => [i.id, coerce(raw[i.id], i.type)]));
        const r = def.compute(args, params, ctx);
        for (const o of def.outputs) result[o.id] = coerce(r[o.id], o.type);
      }
    } catch {
      /* entrée invalide : sorties laissées vides */
    }

    visiting.delete(memoKey);
    memo.set(memoKey, result);
    return result;
  }

  // ── Construction des cibles ──────────────────────────────

  const isMapped = (nodeId, f) => incoming.has(inKey(nodeId, f.id)) || (f.children ?? []).some((c) => isMapped(nodeId, c));

  /** Sans lien sur le tableau cible, la 1re liste source branchée sur un enfant dicte l'itération. */
  function implicitDriver(nodeId, children, scope) {
    for (const c of children) {
      if (c.type === 'array' || !incoming.has(inKey(nodeId, c.id))) continue;
      const v = upstream(nodeId, c.id, scope).value;
      if (Array.isArray(v) && bindsOf(v)) return v;
    }
    return undefined;
  }

  function buildObject(nodeId, fields, scope, preview) {
    const obj = {};
    for (const f of fields) obj[f.name] = buildField(nodeId, f, scope, preview);
    return obj;
  }

  /**
   * Valeur absente pour un champ cible : rien, ou un texte vide hors champ texte. Elle reste absente (et non
   * 0, liste vide ou date invalide), comme le suppose le contrôle des cibles.
   */
  const absent = (v, f) => v === undefined || v === null || (v === '' && targetSocketType(f) !== 'string');

  /** Aperçu des sous-champs repris d'un objet entier (1er élément d'une liste). */
  function previewMirror(fields, value, preview) {
    const item = Array.isArray(value) ? value[0] : value;
    for (const c of fields) {
      const cv = isPlainObject(item) ? item[c.name] : undefined;
      if (!(c.id in preview)) preview[c.id] = cv;
      if (c.children) previewMirror(c.children, cv, preview);
    }
  }

  function buildField(nodeId, f, scope, preview) {
    const up = upstream(nodeId, f.id, scope);
    const children = f.children ?? [];
    let v = null;

    if (f.mirror && up.connected) {
      // Objet entier (structure reprise d'une source) : la valeur telle quelle ; une liste d'objets en fait un élément.
      v = f.type === 'array' ? coerce(up.value, 'any[]') : isPlainObject(up.value) ? up.value : null;
      previewMirror(children, v, preview);
    } else if (f.type === 'array' && f.item === 'object') {
      const structured = children.some((c) => isMapped(nodeId, c));
      const list = up.connected ? coerce(up.value, 'any[]') : implicitDriver(nodeId, children, scope);
      if (list) {
        const binds = bindsOf(list);
        v = list.map((item, i) => (structured ? buildObject(nodeId, children, extend(scope, binds?.[i], item, i), preview) : item));
      } else {
        v = structured ? [buildObject(nodeId, children, scope, preview)] : [];
      }
    } else if (f.type === 'array') {
      // Valeur absente : laissée absente (et non remplacée par une liste vide), pour que le contrôle la voie.
      v = up.connected && !absent(up.value, f) ? writeDateValue(f, coerce(readDateValue(f, up.value), targetSocketType(f))) : up.connected ? null : [];
    } else if (f.type === 'object') {
      const base = up.connected && isPlainObject(up.value) ? up.value : {};
      const built = buildObject(nodeId, children, scope, preview);
      const obj = { ...base };
      for (const c of children) if (isMapped(nodeId, c) || !(c.name in base)) obj[c.name] = built[c.name];
      v = obj;
    } else if (up.connected && !absent(up.value, f)) {
      // Champ avec un format de date : un texte dans ce format est lu comme une date, la date est écrite dans ce format.
      v = writeDateValue(f, coerce(readDateValue(f, up.value), targetSocketType(f)));
    }

    if (!(f.id in preview)) preview[f.id] = v;
    return v;
  }

  const outputs = new Map();
  const targets = new Map();
  for (const n of nodes) {
    if (n.type === 'transform') outputs.set(n.id, outputsOf(n, ROOT_SCOPE));
    else if (n.type === 'library') outputs.set(n.id, libraryOutputs(n));
    else if (n.type === 'source')
      outputs.set(n.id, {
        ...Object.fromEntries(allFields(n.data.fields).map((f) => [f.id, readSource(n, f.id, ROOT_SCOPE)])),
        [SOURCE_DOC]: readSource(n, SOURCE_DOC, ROOT_SCOPE),
      });
    else if (n.type === 'target') {
      const preview = {};
      const build = (scope) => {
        const root = n.data.mirror && upstream(n.id, SOURCE_DOC, scope);
        if (!root?.connected) return buildObject(n.id, n.data.fields, scope, preview);
        // Cible entière reprise d'une source : le document tel quel, plus les champs propres à la cible.
        const doc = isPlainObject(root.value) ? root.value : {};
        previewMirror(n.data.fields.filter(isRootCopy), doc, preview);
        return { ...doc, ...buildObject(n.id, n.data.fields.filter((f) => !isRootCopy(f)), scope, preview) };
      };
      const repeat = upstream(n.id, TARGET_REPEAT, ROOT_SCOPE);
      if (repeat.connected) {
        // Un document par élément ; l'élément courant est celui-ci, son index celui qu'il a parmi ses frères.
        const list = coerce(repeat.value, 'any[]');
        const binds = bindsOf(list);
        const index = siblingIndexes(binds, list.length);
        targets.set(n.id, { value: list.map((item, i) => build(extend(ROOT_SCOPE, binds?.[i], item, index[i]))), preview, repeated: true });
      } else targets.set(n.id, { value: build(ROOT_SCOPE), preview });
    }
  }
  return { outputs, targets };
}

/**
 * Index de chaque élément d'une liste parmi ceux qui ont les mêmes éléments parents : les lignes de toutes les
 * factures (`factures[].lignes[]`) sont numérotées 0, 1, 2… dans chaque facture. `binds` (voir lib/lists.js) :
 * pour chaque élément, les éléments source dont il vient, du plus extérieur au sien ; sans eux, l'index est la position.
 */
function siblingIndexes(binds, length) {
  const ids = new WeakMap();
  let seq = 0;
  const idOf = (o) => (typeof o === 'object' && o !== null ? (ids.get(o) ?? (ids.set(o, ++seq), seq)) : JSON.stringify(o));
  const counts = new Map();
  return Array.from({ length }, (_, i) => {
    const parents = Object.values(binds?.[i] ?? {}).slice(0, -1).map(idOf).join('|');
    const k = counts.get(parents) ?? 0;
    counts.set(parents, k + 1);
    return k;
  });
}

/**
 * Sources d'où vient la valeur du champ `fieldId` d'une cible : noms (`data.label`) des nœuds source atteints en
 * remontant les liens. Un nœud qui transmet certaines entrées à sa sortie (`passes`, ex. « Valeurs » de Rechercher
 * par clé) n'est remonté que par elles ; les autres, par toutes leurs entrées reliées.
 */
export function originsOf(allNodes, allEdges, targetId, fieldId) {
  const { nodes, edges } = resolveRelays(allNodes, allEdges);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const found = new Set();
  const seen = new Set();
  const walk = (nodeId, handle) => {
    const key = `${nodeId}:${handle}`;
    if (seen.has(key)) return;
    seen.add(key);
    const node = byId.get(nodeId);
    if (node?.type === 'source') return void found.add(node.data.label || '?');
    if (node?.type !== 'transform') return;
    const pass = TRANSFORMS[node.data.kind]?.passes?.[handle];
    const into = edges.filter((e) => e.target === nodeId);
    const chosen = Array.isArray(pass?.inputs) ? into.filter((e) => pass.inputs.includes(e.targetHandle)) : [];
    for (const e of chosen.length ? chosen : into) walk(e.source, e.sourceHandle);
  };
  for (const e of edges) if (e.target === targetId && e.targetHandle === fieldId) walk(e.source, e.sourceHandle);
  return [...found];
}

/** Ids des sorties d'un nœud (source : ses champs et le document entier ; bloc ; liste de valeurs). */
export function outputIds(node) {
  if (node?.type === 'source') return [SOURCE_DOC, ...allFields(node.data.fields).map((f) => f.id)];
  if (node?.type === 'library') return [LIBRARY_OUTPUT, ...(node.data.mapped ? [LIBRARY_TABLE] : [])];
  if (node?.type === 'transform') return TRANSFORMS[node.data.kind]?.outputs.map((o) => o.id) ?? [];
  return [];
}

/** Refuse les cycles : la source ne doit pas être atteignable depuis la cible (`ignoredEdgeId` : lien en cours de déplacement). */
export function createsCycle(edges, source, target, ignoredEdgeId) {
  const stack = [target];
  const seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    if (id === source) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const e of edges) if (e.source === id && e.id !== ignoredEdgeId) stack.push(e.target);
  }
  return false;
}
