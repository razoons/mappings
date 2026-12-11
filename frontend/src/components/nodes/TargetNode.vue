<template>
  <div class="node node-data" :class="{ selected, collapsed: data.collapsed, locked: readOnly, sized: data.width }" :style="widthStyle(data)">
    <div class="node-header" :style="{ background: HEADER_COLORS.target }">
      <WidthHandle :node-id="id" :read-only="readOnly" />
      <CollapseButton :node-id="id" :collapsed="data.collapsed" />
      <span class="node-kind">{{ t('Cible', 'Target') }}</span>
      <input class="node-title nodrag" :disabled="readOnly" :value="data.label" :title="data.label" @input="updateNodeData(id, { label: $event.target.value })" />
      <span v-if="counts.errors || counts.warnings" class="issue-count" :class="{ error: counts.errors }" :title="countLabel">
        {{ counts.errors ? '⛔' : '⚠' }} {{ counts.errors + counts.warnings }}
      </span>
      <button class="icon-btn nodrag result-btn" :title="t('Voir le résultat (JSON produit et sa conformité au modèle)', 'Show the result (JSON produced and its conformity to the model)')" @click="showResult = true">{{ t('Résultat', 'Result') }}</button>
      <button class="icon-btn nodrag" :title="t('Modèle de données (YAML : type, obligatoire, format de chaque champ)', 'Data model (YAML: type, required, format of each field)')" @click="editing = true">{ }</button>
      <button v-if="modelLink && !data.modelId && !readOnly" class="icon-btn nodrag mdi mdi-database-plus-outline" :title="t('Enregistrer ce modèle dans la bibliothèque, pour le réutiliser dans d’autres mappings', 'Save this model to the library, to reuse it in other mappings')" @click="modelLink.create(id)" />
      <HideUnusedButton :node-id="id" :on="data.hideUnused" />
      <LockButton :node-id="id" :locked="data.locked" />
      <span v-if="data.mirror" class="mirror-mark" :title="t(`Champs repris tels quels de « ${rootSource} » (en tête de liste, en lecture seule) : ils se modifient dans la source, et « Retirer des champs » sur le lien en enlève. Les champs ajoutés ensuite sont propres à la cible.`, `Fields taken as is from “${rootSource}” (first in the list, read-only): change them in the source, and “Remove fields” on the link removes some. Fields added after them belong to the target.`)">⧉</span>
      <template v-if="data.collapsed">
        <Handle :id="SOURCE_DOC" type="target" :position="Position.Left" :connectable="false" class="socket hidden-socket" />
        <Handle v-if="canRepeat" :id="TARGET_REPEAT" type="target" :position="Position.Left" :connectable="false" class="socket hidden-socket" />
        <Handle
          v-for="f in allFields(data.fields)"
          :id="f.id"
          :key="f.id"
          type="target"
          :position="Position.Left"
          :connectable="false"
          class="socket hidden-socket"
        />
      </template>
    </div>
    <ModelLink v-if="modelLink" :node-id="id" :data="data" :read-only="readOnly" />
    <div v-if="!data.collapsed" class="node-body">
      <!-- Répéter pour chaque : y relier une liste pour produire un document par élément. -->
      <div
        v-if="canRepeat"
        class="row doc-row target repeat-row"
        :class="{ 'issue-warning': issues.has(TARGET_REPEAT) }"
        :title="
          t(
            'Répéter pour chaque : y relier une liste (ex. les lignes de facture) pour produire un document par élément. Dans chacun, les champs de cet élément et « Élément courant » (index à partir de 0 dans son parent) valent ceux de l’élément traité.',
            'Repeat for each: link a list to it (e.g. the invoice lines) to produce one document per item. In each one, the fields of that item and “Current item” (index from 0 within its parent) are those of the item being processed.',
          )
        "
      >
        <Handle :id="TARGET_REPEAT" type="target" :position="Position.Left" v-bind="socketAttrs('any[]')" />
        <span class="mdi mdi-repeat" />
        <span>{{ t('Répéter pour chaque', 'Repeat for each') }}</span>
        <span v-if="repeatSource" class="doc-row-source">← {{ repeatSource }} ({{ repeatCount }})</span>
      </div>
      <!-- Toute la cible : y relier une source entière pour en reprendre tous les champs. -->
      <div class="row doc-row target" :title="t('Toute la cible : y relier une source entière (ligne « Toute la source ») pour en reprendre tous les champs, en lecture seule', 'The whole target: link a whole source to it (“Whole source” row) to take all its fields, read-only')">
        <Handle :id="SOURCE_DOC" type="target" :position="Position.Left" v-bind="socketAttrs('object')" />
        <span class="mdi mdi-link-variant" />
        <span>{{ t('Toute la cible', 'Whole target') }}</span>
        <span v-if="data.mirror" class="doc-row-source">← {{ rootSource }}</span>
      </div>
      <FieldTree :node-id="id" :data="data" side="target" :locked="readOnly" :values="previewOf(id)" :connected="connected" :issues="issues" :linked="connected" :hide-unused="!!data.hideUnused" @show-unused="updateNodeData(id, { hideUnused: false })" />
    </div>

    <ResultDialog
      v-model="showResult"
      :label="data.label"
      :fields="data.fields"
      :value="resultOf(id)"
      :sources="loadedFiles"
    />

    <TextDialog
      v-model="editing"
      :title="`${t('Modèle de données', 'Data model')} — ${data.label}`"
      :description="
        t(
          'Modèle de données de la cible : pour chaque champ, son type, s’il est obligatoire (required) et son format. Les champs retrouvés par leur nom gardent leurs liens. Pour partir du format attendu, collez-le en JSON puis « Importer un exemple JSON ».',
          'Data model of the target: for each field, its type, whether it is required and its format. Fields found by name keep their links. To start from the expected format, paste it as JSON then “Import a JSON example”.',
        )
      "
      :initial="model.initial()"
      :actions="model.actions"
      :read-only="readOnly || !!data.mirror"
    />
  </div>
</template>

<script setup>
import { computed, inject, ref, watch } from 'vue';
import { Handle, Position, useVueFlow } from '@vue-flow/core';
import TextDialog from '../TextDialog.vue';
import ResultDialog from '../ResultDialog.vue';
import CollapseButton from './CollapseButton.vue';
import LockButton from './LockButton.vue';
import HideUnusedButton from './HideUnusedButton.vue';
import FieldTree from './FieldTree.vue';
import ModelLink from './ModelLink.vue';
import { allFields, findChain, pathLabel } from '../../lib/fields';
import { SOURCE_DOC, TARGET_REPEAT } from '../../lib/structure';
import { t } from '../../lib/i18n';
import { countIssues } from '../../lib/rules';
import { TRANSFORMS } from '../../lib/transforms';
import { HEADER_COLORS } from '../../lib/types';
import { COMPOSITE_KEY, DATA_FILES_KEY, MODEL_LINK_KEY, socketAttrs, useFieldEditor, useModelEditor, useReadOnly, useResults, widthStyle } from './shared';
import WidthHandle from './WidthHandle.vue';

defineOptions({ inheritAttrs: false });

const props = defineProps({
  id: { type: String, required: true },
  data: { type: Object, required: true },
  selected: Boolean,
});

const { updateNodeData, edges, nodes } = useVueFlow();
const { previewOf, issuesOf, resultOf } = useResults();
const files = inject(DATA_FILES_KEY);
// Absent hors de l'éditeur (aperçus de la documentation).
const modelLink = inject(MODEL_LINK_KEY, null);
const showResult = ref(false);
/** Fichiers de données chargés sur les sources (« Boutique : commandes.json »). */
const loadedFiles = computed(() =>
  nodes.value.filter((n) => n.type === 'source' && files.get(n.id)?.doc).map((n) => `${n.data.label} : ${files.get(n.id).name}`),
);
const ops = useFieldEditor(props.id, () => props.data);
const editing = ref(false);
const model = useModelEditor(() => props.data, ops);
watch(editing, (open) => open && model.reset());
const readOnly = useReadOnly(() => props.data.locked);

const issues = computed(() => issuesOf(props.id));
const counts = computed(() => countIssues(issues.value));
const countLabel = computed(
  () =>
    t(
      `${counts.value.errors} erreur(s), ${counts.value.warnings} avertissement(s) — détail dans le panneau Contrôles`,
      `${counts.value.errors} error(s), ${counts.value.warnings} warning(s) — details in the Checks panel`,
    ),
);

/** Nom de la source reliée à la cible entière (en remontant les « Retirer des champs »). */
const rootSource = computed(() => {
  let e = edges.value.find((x) => x.target === props.id && x.targetHandle === SOURCE_DOC);
  for (let i = 0; e && i < 50; i++) {
    const n = nodes.value.find((x) => x.id === e.source);
    if (n?.type !== 'transform') return n?.data.label ?? '';
    e = edges.value.find((x) => x.target === n.id && x.targetHandle === 'obj');
  }
  return '';
});

/** Le modèle composite produit un seul document : pas de répétition dans son schéma. */
const composite = inject(COMPOSITE_KEY, null);
const canRepeat = computed(() => !composite?.value);

/** Ce qui est relié à « Répéter pour chaque » : champ source (« Factures.lignes[] ») ou nœud, et nombre de documents. */
const repeatSource = computed(() => {
  const e = edges.value.find((x) => x.target === props.id && x.targetHandle === TARGET_REPEAT);
  const n = e && nodes.value.find((x) => x.id === e.source);
  if (!n) return '';
  const chain = n.type === 'source' && findChain(n.data.fields, e.sourceHandle);
  return chain ? `${n.data.label}.${pathLabel(chain)}` : n.data.label || TRANSFORMS[n.data.kind]?.label || '';
});
const repeatCount = computed(() => {
  const v = resultOf(props.id);
  return Array.isArray(v) ? v.length : 1;
});

const connected = computed(() => new Set(edges.value.filter((e) => e.target === props.id).map((e) => e.targetHandle)));
</script>
