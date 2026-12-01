<template>
  <div class="col-labels tree-cols">
    <span>{{ t('Champ', 'Field') }}</span>
    <span>{{ t('Type', 'Type') }}</span>
    <span>{{ t('Valeur', 'Value') }}</span>
  </div>

  <div
    v-for="{ field: f, depth, chain, hidden } in shownRows"
    :key="f.id"
    class="row field-row tree-cols"
    :class="[{ dragging: draggedId === f.id, mirrored: isMirrored(f), 'container-row': isContainer(f) }, dropClass(f.id), levelOf(f) && `issue-${levelOf(f)}`]"
    @mouseenter="hoverList(f)"
    @mouseleave="unhoverList"
    @dragover="overTarget($event, f.id, dropPosition($event, f))"
    @dragleave="leave($event, f.id)"
    @drop="dropOn"
  >
    <div class="field-main" :style="{ paddingLeft: `${depth * 14}px` }">
      <span v-if="locked || isMirrored(f)" class="grip-space" />
      <span
        v-else
        class="grip nodrag"
        draggable="true"
        :title="t('Glisser pour déplacer le champ', 'Drag to move the field')"
        @dragstart="startDrag($event, f)"
        @dragend="endDrag"
      >⋮⋮</span>
      <button
        v-if="isContainer(f)"
        class="toggle nodrag"
        :title="f.collapsed ? t('Déplier', 'Expand') : t('Replier', 'Collapse')"
        @click="ops.toggle(f.id)"
      >{{ f.collapsed ? '▸' : '▾' }}</button>
      <span v-else class="toggle" />
      <span v-if="originOf(f, chain)" class="field-origin mdi mdi-link-variant" :title="`${t('Vient de', 'Comes from')} « ${originOf(f, chain)} »`" />
      <input class="nodrag" :disabled="locked || isMirrored(f)" :value="f.name" :title="mirrorTitle(f) || f.description || undefined" @input="ops.rename(f.id, $event.target.value)" />
      <span v-if="f.mirror && side === 'target'" class="mirror-mark" :title="t('Champs repris tels quels de l’objet relié (une source entière) : ils se modifient dans la source, et « Retirer des champs » sur le lien en enlève', 'Fields taken as is from the linked object (a whole source): change them in the source, and “Remove fields” on the link removes some')">⧉</span>
      <button
        class="required-btn nodrag"
        :class="{ on: f.required && !optionalParent(chain), latent: f.required && optionalParent(chain) }"
        :disabled="locked || isMirrored(f)"
        :title="requiredTitle(f, chain)"
        @click="ops.setRules(f.id, { required: !f.required })"
      >*</button>
      <button
        v-if="f.generated"
        class="generated-mark mdi mdi-flash nodrag"
        :disabled="locked || isMirrored(f)"
        :title="t('Auto-généré : valeur produite par le système cible, le champ n’a pas besoin d’être mappé (cliquer pour retirer)', 'Self-generated: value produced by the target system, the field does not need to be mapped (click to remove)')"
        @click="ops.setRules(f.id, { generated: false })"
      />
      <FieldRules :field="f" :locked="locked || isMirrored(f)" @update="ops.setRules(f.id, $event)" />
    </div>

    <select class="type-select nodrag" :disabled="locked || isMirrored(f)" :value="typeKey(f)" @change="ops.setType(f.id, $event.target.value)">
      <option v-for="[k, label] in TYPE_OPTIONS" :key="k" :value="k">{{ label }}</option>
    </select>

    <span v-if="exampleEditable(f, chain)" class="field-value editable">
      <input
        v-if="f.type === 'boolean'"
        type="checkbox"
        class="nodrag"
        :checked="exampleOf(chain) === true"
        :title="t('Exemple (données du calcul tant qu’aucun fichier n’est chargé)', 'Example (data used until a file is loaded)')"
        @change="setExample(chain, $event.target.checked)"
      />
      <select
        v-else-if="libraryOf(f)"
        class="value-input nodrag"
        :class="{ invalid: exampleProblem(f, chain) }"
        :value="libraryChoice(f, chain)"
        :title="exampleProblem(f, chain) || `${t('Exemple, parmi les valeurs de', 'Example, among the values of')} « ${libraryOf(f).label} » — ${t('L au survol pour afficher la liste', 'L on hover to show the list')}`"
        @change="setExample(chain, $event.target.value === '' ? null : libraryOf(f).values[Number($event.target.value)])"
      >
        <option value="">—</option>
        <option v-if="libraryChoice(f, chain) === '?'" value="?" disabled>{{ exampleText(chain) }}</option>
        <option v-for="(v, i) in libraryOf(f).values" :key="i" :value="i">{{ v }}</option>
      </select>
      <input
        v-else
        class="value-input nodrag"
        :class="{ invalid: exampleProblem(f, chain) }"
        :value="exampleText(chain)"
        :placeholder="examplePlaceholder(f)"
        :inputmode="f.type === 'number' || f.type === 'integer' ? 'decimal' : undefined"
        :title="exampleProblem(f, chain) || exampleHint(f)"
        @change="setExample(chain, parseExample(f, $event.target.value))"
        @keydown.enter="$event.target.blur()"
      />
    </span>
    <span v-else class="field-value" :class="{ empty: isUnmapped(f) }" :title="issueText(f) || formatValue(values[f.id])">
      <span v-if="levelOf(f)" class="issue-mark" :class="levelOf(f)">{{ levelOf(f) === 'error' ? '⛔' : '⚠' }}</span>
      {{ isUnmapped(f) ? (f.generated ? t('auto-généré', 'self-generated') : t('non mappé', 'not mapped')) : values[f.id] === undefined ? '—' : formatValue(values[f.id]) }}
    </span>

    <span v-if="!locked && !isMirrored(f)" class="row-actions">
      <button v-if="isContainer(f) && !(f.mirror && side === 'target')" class="icon-btn nodrag" :title="t('Ajouter un sous-champ', 'Add a sub-field')" @click="ops.addChild(f.id)">+</button>
      <button class="icon-btn danger nodrag" :title="t('Supprimer', 'Delete')" @click="ops.remove(f.id)">×</button>
    </span>

    <Handle v-if="sockets && !isMirrored(f)" :id="f.id" :type="side" :position="position" v-bind="socketAttrs(socketType(chain))" />
    <!-- Sockets des descendants repliés : invisibles, leurs liens convergent sur cette ligne. -->
    <Handle
      v-for="h in sockets ? hidden.filter((x) => !isMirrored(x)) : []"
      :id="h.id"
      :key="h.id"
      :type="side"
      :position="position"
      :connectable="false"
      class="socket hidden-socket"
    />
  </div>

  <button
    v-if="hiddenCount"
    class="add-field nodrag unused-note"
    :title="t('Champs sans lien et sans erreur ni avertissement', 'Fields with no link and no error or warning')"
    @click="emit('show-unused')"
  >
    {{ count(hiddenCount, 'champ inutilisé masqué', 'unused field hidden', 'champs inutilisés masqués', 'unused fields hidden') }} — {{ t('tout afficher', 'show all') }}
  </button>
  <button
    v-else-if="!locked"
    class="add-field nodrag"
    :class="dropClass(null)"
    @click="ops.add"
    @dragover="overTarget($event, null, 'inside-end')"
    @dragleave="drop?.id === null && (drop = null)"
    @drop="dropOn"
  >
    {{ draggedId ? t('Déposer ici pour placer à la racine', 'Drop here to place at the root') : t('+ Ajouter un champ', '+ Add a field') }}
  </button>
</template>

<script setup>
import { computed, inject, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import { Handle, Position, useVueFlow } from '@vue-flow/core';
import { checkDocument, describeProblem } from '../../lib/conformity';
import { count, t } from '../../lib/i18n';
import { displayDateFormat, isDateType } from '../../lib/dateFormats';
import { descendantIds, findChain, flattenRows, isContainer, optionalParent, sourceSocketType, targetSocketType, TYPE_OPTIONS, typeKey } from '../../lib/fields';
import { isPlainObject } from '../../lib/lists';
import { formatValue } from '../../lib/types';
import FieldRules from './FieldRules.vue';
import { mirroredIds } from '../../lib/structure';
import { DATA_FILES_KEY, dragState, FIELD_ORIGIN_KEY, hoveredList, OPEN_LIST_KEY, socketAttrs, useFieldEditor, useLibraries } from './shared';

const props = defineProps({
  nodeId: { type: String, required: true },
  /** Données du nœud (`fields`, et `sample` pour une source). */
  data: { type: Object, required: true },
  side: { type: String, required: true },
  /** Valeur affichée par champ. */
  values: { type: Object, required: true },
  /** Côté cible : ids des champs reliés. */
  connected: { type: Set, default: null },
  /** Côté cible : problèmes de validation par champ. */
  issues: { type: Map, default: null },
  locked: Boolean,
  /** Sockets de liaison (absents dans l'éditeur de modèles : un modèle n'est relié à rien). */
  sockets: { type: Boolean, default: true },
  /** Masquer les champs inutilisés : sans lien (ids de `linked`) et sans problème, eux et leurs sous-champs. */
  hideUnused: Boolean,
  /** Ids des champs reliés (côté source comme côté cible), pour `hideUnused`. */
  linked: { type: Set, default: null },
});
const emit = defineEmits(['show-unused']);

// Les données d'exemple d'une source suivent la structure ; celles d'une cible (exemples donnés) restent telles quelles.
const ops = useFieldEditor(props.nodeId, () => props.data, { reshape: props.side === 'source' });
const { updateNodeData, updateNodeInternals } = useVueFlow();
const files = inject(DATA_FILES_KEY, null);
const rows = computed(() => flattenRows(props.data.fields));
/** Champ utile : relié, ou avec une erreur ou un avertissement, lui ou l'un de ses sous-champs. */
const isUsed = (f) => isMirrored(f) || !!props.linked?.has(f.id) || !!props.issues?.get(f.id)?.length || (f.children ?? []).some(isUsed);
const shownRows = computed(() => (props.hideUnused ? rows.value.filter((r) => isUsed(r.field)) : rows.value));
const hiddenCount = computed(() => rows.value.length - shownRows.value.length);
const position = computed(() => (props.side === 'source' ? Position.Right : Position.Left));
const draggedId = ref(null);
const drop = ref(null);

// Modèle composite : la source d'où vient chaque champ, en préfixe de son nom.
const fieldOrigin = inject(FIELD_ORIGIN_KEY, null);
/** Source d'où vient le champ ; rien sur un sous-champ qui vient de la même source que son parent (déjà dit par lui). */
const originOf = (f, chain) => {
  if (isMirrored(f)) return '';
  const origin = fieldOrigin?.(props.nodeId, f.id) ?? '';
  const parent = chain.at(-2);
  return parent && origin === (fieldOrigin?.(props.nodeId, parent.id) ?? '') ? '' : origin;
};

const socketType = (chain) => (props.side === 'source' ? sourceSocketType(chain) : targetSocketType(chain.at(-1)));

const isMapped = (f) => props.connected.has(f.id) || (f.children ?? []).some(isMapped);
const isUnmapped = (f) => props.connected !== null && !isMirrored(f) && !isMapped(f);

// Objet entier relié à un champ cible : ses sous-champs, repris de la source, sont en lecture seule.
const mirrored = computed(() => (props.side === 'target' ? mirroredIds(props.data) : new Set()));
const isMirrored = (f) => mirrored.value.has(f.id);
const mirrorTitle = (f) => (isMirrored(f) ? t('Repris de l’objet relié : non modifiable ici', 'Taken from the linked object: cannot be changed here') : '');

const libraries = useLibraries();
/** Bibliothèque d'un champ simple (pas une liste), si elle existe. */
const libraryOf = (f) => (f.type !== 'array' && f.format?.library ? libraries.value.get(f.format.library) : undefined);

// Touche L sur un champ survolé qui se réfère à une liste (champ simple ou liste de valeurs) : affiche la liste.
const openList = inject(OPEN_LIST_KEY, null);
let showHovered = null;
function hoverList(f) {
  unhoverList();
  if (!openList || !f.format?.library) return;
  showHovered = () => {
    const lib = libraries.value.get(f.format.library);
    if (lib) openList(lib);
  };
  hoveredList.current = showHovered;
}
function unhoverList() {
  if (showHovered && hoveredList.current === showHovered) hoveredList.current = null;
  showHovered = null;
}
onBeforeUnmount(unhoverList);

/** Rang de l'exemple dans la bibliothèque (`''` sans exemple, `'?'` s'il n'en fait pas partie). */
function libraryChoice(f, chain) {
  const v = exampleOf(chain);
  if (v === undefined || v === null || v === '') return '';
  const i = libraryOf(f).indexOf(v);
  return i >= 0 ? i : '?';
}

const issuesOf = (f) => props.issues?.get(f.id) ?? [];
const levelOf = (f) => {
  const list = issuesOf(f);
  return list.some((i) => i.level === 'error') ? 'error' : list.length ? 'warning' : null;
};
const issueText = (f) => issuesOf(f).map((i) => i.message).join('\n');

// ── Exemple d'une source, modifiable dans la colonne Valeur ─────────────
// Pour un champ simple ou une liste de valeurs simples (éléments séparés par des virgules), hors liste d'objets, sans fichier de données chargé (sinon la valeur vient du fichier).

/** Données d'exemple de la source (`null` si elles sont illisibles). */
const sampleDoc = computed(() => {
  if (props.side !== 'source') return null;
  try {
    const doc = JSON.parse(props.data.sample || '{}');
    return isPlainObject(doc) ? doc : {};
  } catch {
    return null;
  }
});

const exampleEditable = (f, chain) =>
  !!sampleDoc.value &&
  !props.locked &&
  !files?.get(props.nodeId) &&
  !isContainer(f) &&
  chain.slice(0, -1).every((c) => c.type !== 'array');

const exampleOf = (chain) => chain.reduce((v, c) => (isPlainObject(v) ? v[c.name] : undefined), sampleDoc.value);
const exampleText = (chain) => {
  const v = exampleOf(chain);
  if (v === undefined || v === null) return '';
  if (!Array.isArray(v)) return String(v);
  // Liste de textes : chaque élément entre guillemets (il peut contenir des virgules, ou être vide).
  const quoted = (chain.at(-1).item ?? 'string') === 'string';
  return v.map((x) => (quoted ? `"${String(x ?? '').replace(/[\\"]/g, '\\$&')}"` : String(x ?? ''))).join(', ');
};
const examplePlaceholder = (f) => {
  if (f.type === 'array') return (f.item ?? 'string') === 'string' ? '"a", "b, c", ""' : '1, 2, 3';
  if (f.format?.dateFormat && isDateType(f.type)) return displayDateFormat(f.format.dateFormat);
  if (f.type === 'datetime') return t('AAAA-MM-JJTHH:mm:ss', 'YYYY-MM-DDTHH:mm:ss');
  return f.type === 'date' ? t('AAAA-MM-JJ', 'YYYY-MM-DD') : '—';
};
const exampleHint = (f) =>
  `${t('Exemple (données du calcul tant qu’aucun fichier n’est chargé)', 'Example (data used until a file is loaded)')}${
    f.type !== 'array'
      ? ''
      : (f.item ?? 'string') === 'string'
        ? t(' — textes entre guillemets, séparés par des virgules ("" : texte vide)', ' — texts in quotes, separated by commas ("": empty text)')
        : t(' — éléments séparés par des virgules', ' — items separated by commas')
  } — ${t('Entrée pour valider', 'Enter to confirm')}`;

/**
 * Éléments d'une liste saisie : séparés par des virgules ; un élément entre guillemets est pris tel quel
 * (virgules comprises, `\"` pour un guillemet, `""` pour un texte vide). Un élément vide sans guillemets est ignoré.
 */
function splitList(text) {
  const items = [];
  let i = 0;
  while (i <= text.length) {
    while (text[i] === ' ' || text[i] === '\t') i++;
    if (text[i] === '"') {
      let value = '';
      for (i++; i < text.length && text[i] !== '"'; i++) {
        if (text[i] === '\\' && i + 1 < text.length) i++;
        value += text[i];
      }
      items.push(value);
      while (i < text.length && text[i] !== ',') i++; // après le guillemet fermant : jusqu'à la virgule
    } else {
      const comma = text.indexOf(',', i);
      const end = comma < 0 ? text.length : comma;
      const value = text.slice(i, end).trim();
      if (value !== '') items.push(value);
      i = end;
    }
    i++;
  }
  return items;
}

/** Valeur saisie convertie selon le type du champ (un nombre illisible reste un texte : le contrôle le signale). */
function parseExample(f, text) {
  if (text === '') return null;
  if (f.type === 'array') {
    return splitList(text).map((item) => parseScalar(f.item ?? 'string', item));
  }
  return parseScalar(f.type, text);
}

/** Une valeur simple saisie, convertie selon son type. */
function parseScalar(type, text) {
  if (type === 'number' || type === 'integer') {
    const n = Number(text.trim().replace(',', '.'));
    return Number.isNaN(n) ? text : n;
  }
  if (type === 'boolean') {
    const word = text.trim().toLowerCase();
    if (['true', 'vrai', 'oui', '1'].includes(word)) return true;
    if (['false', 'faux', 'non', '0'].includes(word)) return false;
  }
  return text;
}

/** Problème de l'exemple au regard du type et du format du champ (message, ou `null`). */
/** Infobulle de l'astérisque : un champ obligatoire sous un parent optionnel peut manquer, l'astérisque est alors éteint. */
function requiredTitle(f, chain) {
  if (!f.required) return t('Optionnel (cliquer pour le rendre obligatoire)', 'Optional (click to make it required)');
  const parent = optionalParent(chain);
  if (!parent) return t('Obligatoire (cliquer pour le rendre optionnel)', 'Required (click to make it optional)');
  return t(
    `Obligatoire dans « ${parent.name} », mais « ${parent.name} » est optionnel : le champ peut manquer. Rendre « ${parent.name} » obligatoire pour le garantir (cliquer ici pour rendre ce champ optionnel)`,
    `Required within “${parent.name}”, but “${parent.name}” is optional: the field may be missing. Make “${parent.name}” required to guarantee it (click here to make this field optional)`,
  );
}

function exampleProblem(f, chain) {
  const v = exampleOf(chain);
  if (v === undefined || v === null) return f.required ? t('Obligatoire : donnez un exemple', 'Required: give an example') : null;
  const p = checkDocument([f], { [f.name]: v }, libraries.value).find((x) => x.level === 'error');
  return p ? describeProblem(p) : null;
}

function setExample(chain, value) {
  const doc = structuredClone(sampleDoc.value);
  let node = doc;
  for (const c of chain.slice(0, -1)) {
    if (!isPlainObject(node[c.name])) node[c.name] = {};
    node = node[c.name];
  }
  if (value === null) delete node[chain.at(-1).name];
  else node[chain.at(-1).name] = value;
  updateNodeData(props.nodeId, { sample: JSON.stringify(doc, null, 2) });
}

// Les handles visibles changent avec l'arbre : Vue Flow doit les re-mesurer.
watch(
  () => shownRows.value.map((r) => `${r.field.id}:${r.depth}`).join('|'),
  () => nextTick(() => updateNodeInternals([props.nodeId])),
);

/** Position de dépôt selon la hauteur du curseur dans la ligne survolée. */
function dropPosition(e, f) {
  const rect = e.currentTarget.getBoundingClientRect();
  const y = (e.clientY - rect.top) / rect.height;
  if (!isContainer(f)) return y < 0.5 ? 'before' : 'after';
  if (y < 0.3) return 'before';
  if (f.collapsed) return y > 0.7 ? 'after' : 'inside-end';
  return 'inside-start'; // déplié : ses enfants suivent directement la ligne
}

const canDropOn = (targetId, pos) => {
  const d = dragState.current;
  if (targetId && mirrored.value.has(targetId)) return false;
  if (pos?.startsWith('inside') && findChain(props.data.fields, targetId ?? '')?.at(-1)?.mirror && props.side === 'target') return false;
  return d?.nodeId === props.nodeId && targetId !== d.fieldId && !d.forbidden.has(targetId ?? '');
};

function startDrag(e, f) {
  dragState.current = { nodeId: props.nodeId, fieldId: f.id, forbidden: new Set(descendantIds(f)) };
  e.dataTransfer.effectAllowed = 'move';
  e.dataTransfer.setData('text/plain', f.name);
  const row = e.currentTarget.closest('.field-row');
  if (row) e.dataTransfer.setDragImage(row, 12, 12);
  draggedId.value = f.id;
}

function endDrag() {
  dragState.current = null;
  draggedId.value = null;
  drop.value = null;
}

function overTarget(e, targetId, pos) {
  if (!canDropOn(targetId, pos)) return;
  e.preventDefault();
  e.stopPropagation();
  e.dataTransfer.dropEffect = 'move';
  if (drop.value?.id !== targetId || drop.value?.pos !== pos) drop.value = { id: targetId, pos };
}

function leave(e, id) {
  if (!e.currentTarget.contains(e.relatedTarget) && drop.value?.id === id) drop.value = null;
}

function dropOn(e) {
  e.preventDefault();
  if (dragState.current && drop.value) ops.move(dragState.current.fieldId, drop.value.id, drop.value.pos);
  endDrag();
}

const dropClass = (id) => (drop.value && drop.value.id === id ? `drop-${drop.value.pos}` : '');
</script>
