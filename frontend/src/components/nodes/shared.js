import { computed, inject, nextTick } from 'vue';
import { useVueFlow } from '@vue-flow/core';
import { allFields, applyTypeKey, descendantIds, findChain, isContainer, mapField, moveField, newField, parseDocument, removeField, reshapeSample, syncFields } from '../../lib/fields';
import { fieldsToYaml, yamlToFields } from '../../lib/modelYaml';
import { cleanFormat } from '../../lib/formats';
import { t } from '../../lib/i18n';
import { isPlainObject } from '../../lib/lists';
import { baseOf, isList, SOCKET_COLORS, socketTitle } from '../../lib/types';

/** Résultat de l'évaluation du graphe, fourni par l'éditeur. */
export const RESULTS_KEY = Symbol('results');

export function useResults() {
  const results = inject(RESULTS_KEY);
  return {
    outputsOf: (nodeId) => results.value.outputs.get(nodeId) ?? {},
    previewOf: (nodeId) => results.value.targets.get(nodeId)?.preview ?? {},
    /** Document produit par une cible. */
    resultOf: (nodeId) => results.value.targets.get(nodeId)?.value ?? {},
    /** Problèmes de validation d'une cible, par champ. */
    issuesOf: (nodeId) => results.value.issues.byNode.get(nodeId) ?? new Map(),
  };
}

/** Bibliothèques de valeurs du schéma (ref d'une Map, voir lib/libraries.js), fournies par l'éditeur. */
export const LIBRARIES_KEY = Symbol('libraries');

/** Bibliothèques de valeurs du schéma (ref d'une Map id → bibliothèque ; vide hors de l'éditeur). */
export const useLibraries = () => inject(LIBRARIES_KEY, computed(() => new Map()));

/** Fichiers de données des sources (`get`, `load`, `clear` par id de nœud), fournis par l'éditeur. */
export const DATA_FILES_KEY = Symbol('dataFiles');

/**
 * Lien d'un nœud source ou cible avec la bibliothèque de modèles, fourni par l'éditeur : `create`, `save`, `saveAs`,
 * `revert`, `unlink` (par id de nœud) et `otherFlows(modelId)` (nombre d'autres flux qui utilisent le modèle).
 */
export const MODEL_LINK_KEY = Symbol('modelLink');
/** Même chose pour un nœud Liste de valeurs et les listes partagées de la bibliothèque (`data.listId`). */
export const LIST_LINK_KEY = Symbol('listLink');

/**
 * Origine des champs d'un modèle composite, fournie par l'éditeur : `(nodeId, fieldId)` → nom de la source d'où
 * vient le champ (« Commande en ligne », « Fichier fidélité »), ou `''`.
 */
export const FIELD_ORIGIN_KEY = Symbol('fieldOrigin');

/** Verrou de tout le schéma (ref booléenne), fourni par l'éditeur. */
export const SCHEMA_LOCK_KEY = Symbol('schemaLock');
/** Vrai quand le schéma ouvert est celui d'un modèle composite (absent ailleurs). */
export const COMPOSITE_KEY = Symbol('composite');

/** Bouton « + » au milieu d'un lien : `(edgeId, { x, y })` ouvre le menu des nœuds à y intercaler (position écran). */
export const EDGE_INSERT_KEY = Symbol('edgeInsert');

/**
 * Afficher une liste de valeurs, fourni par l'éditeur : `(lib)` (ensemble de valeurs de `useLibraries`) centre la vue
 * sur son nœud s'il est dans le schéma, sinon ouvre la liste partagée dans la bibliothèque.
 */
export const OPEN_LIST_KEY = Symbol('openList');

/** Champ survolé qui se réfère à une liste de valeurs : `current` est la fonction qui l'affiche (touche `L`), ou `null`. */
export const hoveredList = { current: null };

/** Un nœud est en lecture seule s'il est verrouillé lui-même ou si tout le schéma l'est. */
export function useReadOnly(getLocked) {
  const schemaLocked = inject(SCHEMA_LOCK_KEY);
  return computed(() => schemaLocked.value || !!getLocked());
}

/** Attributs d'un socket : forme (rond, losange pour une liste, point pour une entrée par élément) et couleur du type. */
export const socketAttrs = (type, perItem = false) => ({
  class: ['socket', { list: isList(type), 'per-item': perItem }],
  style: { background: SOCKET_COLORS[baseOf(type)] },
  title: socketTitle(type) + (perItem ? t(' — évalué pour chaque élément', ' — evaluated for each item') : ''),
});

/** Replie / déplie un nœud ; Vue Flow doit ensuite re-mesurer ses handles. */
export function useCollapse(nodeId) {
  const { updateNodeData, updateNodeInternals } = useVueFlow();
  return (collapsed) => {
    updateNodeData(nodeId, { collapsed });
    nextTick(() => updateNodeInternals([nodeId]));
  };
}

/** Champ en cours de glisser-déposer (partagé entre nœuds : on ne dépose que dans le nœud d'origine). */
export const dragState = { current: null };

/**
 * Opérations sur l'arbre de champs d'un nœud source ou cible. Si `reshape` (source) et `data.sample` défini,
 * chaque changement de structure réécrit aussi les données d'exemple (sauf si elles sont invalides).
 * `getData` renvoie les données à jour du nœud (Vue Flow remplace l'objet à chaque modification).
 */
export function useFieldEditor(nodeId, getData, { reshape = true } = {}) {
  const { updateNodeData, edges, removeEdges } = useVueFlow();

  const dropEdgesOf = (ids) => {
    const set = new Set(ids);
    const gone = edges.value.filter(
      (e) => (e.source === nodeId && set.has(e.sourceHandle)) || (e.target === nodeId && set.has(e.targetHandle)),
    );
    if (gone.length) removeEdges(gone);
  };

  const setFields = (next) => {
    const { fields, sample } = getData();
    if (sample === undefined || !reshape) return updateNodeData(nodeId, { fields: next });
    let doc;
    try {
      doc = JSON.parse(sample || '{}');
    } catch {
      return updateNodeData(nodeId, { fields: next });
    }
    const reshaped = reshapeSample(fields, isPlainObject(doc) ? doc : {}, next);
    updateNodeData(nodeId, { fields: next, sample: JSON.stringify(reshaped, null, 2) });
  };
  const update = (id, fn) => setFields(mapField(getData().fields, id, fn));

  return {
    add: () => setFields([...getData().fields, newField(getData().fields)]),
    addChild: (parentId) =>
      update(parentId, (p) => ({ ...p, collapsed: false, children: [...(p.children ?? []), newField(p.children ?? [])] })),
    rename: (id, name) => update(id, (f) => ({ ...f, name })),
    // Simple affichage : le JSON n'est pas concerné.
    toggle: (id) => updateNodeData(nodeId, { fields: mapField(getData().fields, id, (f) => ({ ...f, collapsed: !f.collapsed })) }),
    setType: (id, key) => {
      const field = findChain(getData().fields, id)?.at(-1);
      if (!field) return;
      const next = applyTypeKey(field, key);
      if (!isContainer(next)) dropEdgesOf(descendantIds(field));
      update(id, () => next);
    },
    /** Règles du champ (`required`, `generated`, `format`) : sans effet sur le modèle de données JSON. */
    setRules: (id, rules) =>
      updateNodeData(nodeId, { fields: mapField(getData().fields, id, (f) => {
        const next = { ...f, ...rules };
        if (!next.required) delete next.required;
        if (!next.generated) delete next.generated;
        if (typeof next.description === 'string') next.description = next.description.trim();
        if (!next.description) delete next.description;
        const format = cleanFormat(next);
        if (format) next.format = format;
        else delete next.format;
        return next;
      }) }),
    move: (dragId, targetId, pos) => setFields(moveField(getData().fields, dragId, targetId, pos)),
    remove: (id) => {
      const field = findChain(getData().fields, id)?.at(-1);
      if (field) dropEdgesOf([id, ...descendantIds(field)]);
      setFields(removeField(getData().fields, id));
    },
    /** Nouvelle structure venue du JSON : seuls les liens des champs disparus sont supprimés. */
    sync: (next, extra = {}) => {
      const kept = new Set(allFields(next).map((f) => f.id));
      dropEdgesOf(allFields(getData().fields).map((f) => f.id).filter((id) => !kept.has(id)));
      updateNodeData(nodeId, { ...extra, fields: next });
    },
  };
}

/**
 * Édition du modèle de données d'un nœud en YAML (type, `required` et format de chaque champ).
 * « Importer un exemple JSON » déduit le modèle d'un document collé dans la zone de texte ; pour une source,
 * ce document devient aussi ses valeurs. Les champs retrouvés par leur nom gardent leurs liens et leurs règles.
 */
export function useModelEditor(getData, ops, { source = false } = {}) {
  /** Exemple JSON importé, pas encore enregistré : `{ fields, doc }`. */
  let pending = null;
  const libraries = useLibraries();
  const hasSample = () => getData().sample !== undefined;
  const currentDoc = () => {
    try {
      const doc = JSON.parse(getData().sample || '{}');
      return isPlainObject(doc) ? doc : {};
    } catch {
      return {};
    }
  };

  return {
    initial: () => fieldsToYaml(getData().fields, hasSample() ? currentDoc() : undefined, libraries.value),
    reset: () => (pending = null),
    actions: [
      {
        get label() {
          return t('Importer un exemple JSON', 'Import a JSON example');
        },
        run: (text, setText) => {
          let doc;
          try {
            doc = parseDocument(text);
          } catch (e) {
            throw new Error(
              t(
                `Remplacez le YAML par un document JSON d’exemple, puis cliquez à nouveau (${e.message}).`,
                `Replace the YAML with an example JSON document, then click again (${e.message}).`,
              ),
            );
          }
          const fields = syncFields(getData().fields, doc);
          pending = { fields, doc };
          setText(fieldsToYaml(fields, doc, libraries.value));
          return false;
        },
      },
      {
        get label() {
          return t('Enregistrer', 'Save');
        },
        primary: true,
        run: (text) => {
          const base = pending ?? { fields: getData().fields };
          // Source : données de calcul complètes (valeur type sans exemple) ; cible : seuls les exemples donnés.
          const { fields: next, sample, hasExamples } = yamlToFields(text, base.fields, { defaults: source, libraries: libraries.value });
          const extra = source || hasExamples || hasSample() ? { sample: JSON.stringify(sample, null, 2) } : {};
          ops.sync(next, extra);
          pending = null;
          return true;
        },
      },
    ],
  };
}

/** Style d'un nœud dont la largeur a été réglée à la main (`data.width`, voir WidthHandle). */
export const widthStyle = (data) => (data.width ? { '--node-width': `${data.width}px` } : undefined);
