<template>
  <v-app-bar density="compact" flat border>
    <v-btn
      class="ml-1"
      :icon="collectionsOpen ? 'mdi-dock-left' : 'mdi-folder-multiple-outline'"
      :title="collectionsOpen ? t('Masquer les collections', 'Hide the collections') : t('Afficher les collections', 'Show the collections')"
      @click="collectionsOpen = !collectionsOpen"
    />
    <v-menu location="bottom start">
      <template #activator="{ props: menuProps }">
        <v-btn v-bind="menuProps" prepend-icon="mdi-file-outline" append-icon="mdi-menu-down" class="text-none">{{ t('Fichier', 'File') }}</v-btn>
      </template>
      <v-list density="compact">
        <v-list-item prepend-icon="mdi-folder-open-outline" :title="t('Ouvrir…', 'Open…')" :subtitle="t('Ctrl O — un mapping ou une collection est ajouté', 'Ctrl O — a mapping or a collection is added')" @click="openDocument" />
        <v-list-item prepend-icon="mdi-download-outline" :title="t('Télécharger', 'Download')" :subtitle="t('Ctrl S — collections et bibliothèque', 'Ctrl S — collections and library')" @click="downloadDocument" />
        <v-list-item
          prepend-icon="mdi-school-outline"
          :title="t('Ouvrir une démo', 'Open a demo')"
          :subtitle="t('Un dossier « Démo » dans les mappings et la bibliothèque', 'A “Demo” folder in the mappings and the library')"
          :disabled="!!editingModelId || compositeOpen"
          @click="loadDemo"
        />
        <v-divider class="my-1" />
        <v-list-item prepend-icon="mdi-delete-sweep-outline" base-color="error" :title="t('Tout supprimer', 'Delete everything')" :subtitle="t('Mappings, modèles et listes de valeurs', 'Mappings, models and value lists')" @click="clearAll" />
      </v-list>
    </v-menu>
    <button
      class="doc-name"
      :title="`${doc.modified ? t('Modifié depuis la dernière sauvegarde', 'Changed since the last save') : t('Sauvegardé', 'Saved')} — ${t('cliquer pour changer le nom du fichier téléchargé', 'click to change the name of the downloaded file')}`"
      @click="renameDocumentFile"
    >
      <v-icon icon="mdi-file-document-outline" size="16" />
      <span class="doc-name-text">{{ doc.name ?? DEFAULT_FILE }}</span><span v-if="doc.modified" class="doc-modified"> ●</span>
      <v-icon class="doc-name-edit" icon="mdi-pencil-outline" size="14" />
    </button>
    <v-divider vertical inset class="mx-2" />
    <template v-if="!editingModelId">
      <v-btn icon="mdi-arrow-collapse-vertical" :title="t('Tout replier', 'Collapse all')" @click="collapseAll(true)" />
      <v-btn icon="mdi-arrow-expand-vertical" :title="t('Tout déplier', 'Expand all')" @click="collapseAll(false)" />
      <v-btn icon="mdi-graph-outline" :title="t('Réorganiser le schéma (colonnes dans le sens des liens)', 'Rearrange the schema (columns following the links)')" :disabled="schemaLocked" @click="arrangeSchema" />
      <v-divider vertical inset class="mx-2" />
    </template>
    <span v-if="shown.name" class="flow-name" :class="{ composite: shown.kind }" :title="shown.title">
      <v-icon :icon="shown.icon" size="16" />
      <span v-if="shown.kind" class="flow-kind">{{ shown.kind }}</span>
      <span v-if="shown.folders" class="flow-folders">{{ shown.folders }} ›</span>
      <span class="flow-title">{{ shown.name }}</span>
    </span>
    <v-spacer />
    <v-btn prepend-icon="mdi-help-circle-outline" href="/noeuds" :title="t('Documentation des nœuds', 'Node documentation')">{{ t('Nœuds', 'Nodes') }}</v-btn>
    <v-btn prepend-icon="mdi-email-outline" href="/aide" :title="t('Aide et contact', 'Help and contact')">{{ t('Aide', 'Help') }}</v-btn>
    <LangSwitch />
    <v-btn :icon="isDark ? 'mdi-weather-sunny' : 'mdi-weather-night'" :title="t('Changer de thème', 'Switch theme')" @click="toggleTheme" />
  </v-app-bar>

  <CollectionsPanel
    ref="panelRef"
    v-model="collectionsOpen"
    @export="exportItem"
    @image="exportImage"
    @import="open"
    :editing-model-id="editingModelId"
    @edit-model="editModel"
    @use-model="useModel"
    @new-composite="newComposite"
    @new-mapping="newMapping"
    @open-flow="openFlow"
    @legend="legendOpen = true"
    @shortcuts="shortcutsOpen = true"
    @clear-collections="confirmClearCollections"
    @clear-library="confirmClearLibrary"
  />
  <ImpactDialog :request="impactRequest" />

  <v-main>
    <ModelEditor v-if="editingModelId" ref="modelEditorRef" :item-id="editingModelId" @save="saveEditedModel" @close="closeModelEditor()" />
    <div v-show="!editingModelId" class="editor" @mousemove="mouse = { x: $event.clientX, y: $event.clientY }" @dragover="onModelDragOver" @drop="onModelDrop">
      <VueFlow
        :id="FLOW_ID"
        :node-types="nodeTypes"
        :edge-types="edgeTypes"
        :is-valid-connection="isValidConnection"
        :nodes-draggable="!schemaLocked"
        :nodes-connectable="!schemaLocked"
        :edges-updatable="!schemaLocked"
        :delete-key-code="null"
        :min-zoom="0.2"
        elevate-edges-on-select
        @pane-context-menu="onPaneContextMenu"
        @node-drag-start="dragging = true"
        @node-drag="onNodeDrag"
        @node-drag-stop="onNodeDragStop"
      >
        <Background variant="lines" :gap="24" color="var(--grid)" />
        <Controls :show-interactive="false">
          <ControlButton
            class="schema-lock"
            :class="{ on: schemaLocked }"
            :title="schemaLocked ? t('Déverrouiller le schéma', 'Unlock the schema') : t('Verrouiller tout le schéma (positions, liens et valeurs)', 'Lock the whole schema (positions, links and values)')"
            @click="schemaLocked = !schemaLocked"
          >
            <LockIcon :locked="schemaLocked" />
          </ControlButton>
        </Controls>
        <!-- Modèle composite ouvert : même bandeau que l'éditeur des modèles (brouillon jusqu'à l'enregistrement). -->
        <!-- Bandeau d'un modèle composite : seulement enregistrer, annuler, fermer (le reste dans les infobulles). -->
        <Panel v-if="compositeOpen" position="top-center" class="model-bar">
          <v-btn
            size="small"
            color="primary"
            variant="flat"
            prepend-icon="mdi-content-save-outline"
            :disabled="!compositeDirty"
            :title="`${t('Enregistrer le modèle composite', 'Save the composite model')} — ${compositeUsageText}`"
            @click="saveComposite"
          >
            {{ t('Enregistrer', 'Save') }}
          </v-btn>
          <v-btn size="small" variant="text" prepend-icon="mdi-undo" :disabled="!compositeDirty" :title="t('Annuler les modifications : revenir à la version enregistrée', 'Discard the changes: back to the saved version')" @click="discardComposite">
            {{ t('Annuler', 'Discard') }}
          </v-btn>
          <v-btn
            size="small"
            variant="text"
            icon="mdi-close"
            :title="compositeReturnName ? t(`Fermer et revenir au mapping « ${compositeReturnName} »`, `Close and go back to the mapping “${compositeReturnName}”`) : t('Fermer et revenir au mapping', 'Close and go back to the mapping')"
            @click="closeComposite"
          />
        </Panel>
        <Panel position="top-right" class="side-panel">
          <!-- Boutons flottants d'ajout et de légende, au-dessus du panneau des contrôles. -->
          <v-btn
            class="add-fab side-block text-none"
            color="primary"
            block
            height="48"
            rounded="lg"
            elevation="4"
            prepend-icon="mdi-plus"
            :disabled="schemaLocked"
            :title="t('Ajouter un nœud (Shift A, ou clic droit sur le fond)', 'Add a node (Shift A, or right-click on the background)')"
            @click="openAddMenuBelow"
          >
            {{ t('Ajouter', 'Add') }} <kbd>Shift A</kbd>
          </v-btn>
          <ChecksPanel :issues="results.issues.list" :has-targets="nodes.some((n) => n.type === 'target')" @focus="focusNode" />
        </Panel>
      </VueFlow>
    </div>

    <AddMenu :at="addMenu" @pick="pick" @close="addMenu = null" />

    <!-- Modèle lâché sur le schéma : l'ajouter comme source ou comme cible. -->
    <v-menu
      :model-value="!!modelDrop"
      :target="modelDrop ? [modelDrop.x, modelDrop.y] : undefined"
      @update:model-value="!$event && (modelDrop = null)"
    >
      <v-list density="compact" min-width="240">
        <v-list-subheader>{{ t('Ajouter', 'Add') }} « {{ modelDrop && find(modelDrop.id)?.name }} »</v-list-subheader>
        <v-list-item prepend-icon="mdi-arrow-right-bold-box-outline" :title="t('Comme source', 'As a source')" @click="dropModelAs('source')" />
        <v-list-item prepend-icon="mdi-arrow-left-bold-box-outline" :title="t('Comme cible', 'As a target')" @click="dropModelAs('target')" />
      </v-list>
    </v-menu>

    <v-menu
      :model-value="!!nodeMenu"
      :target="nodeMenu ? [nodeMenu.x, nodeMenu.y] : undefined"
      @update:model-value="!$event && (nodeMenu = null)"
    >
      <v-list density="compact" min-width="220">
        <v-list-subheader v-if="nodeMenu?.ids.length > 1">{{ count(nodeMenu.ids.length, 'nœud', 'node') }}</v-list-subheader>
        <v-list-item
          v-for="entry in nodeMenuEntries"
          :key="entry.label"
          :title="entry.label"
          :base-color="entry.danger ? 'error' : undefined"
          :disabled="entry.disabled"
          @click="entry.action()"
        >
          <template v-if="entry.hint" #append><kbd>{{ entry.hint }}</kbd></template>
        </v-list-item>
      </v-list>
    </v-menu>

    <v-dialog v-model="legendOpen" max-width="980" scrollable>
      <v-card>
        <v-card-title class="d-flex align-center">
          {{ t('Légende', 'Legend') }}
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" size="small" :title="t('Fermer', 'Close')" @click="legendOpen = false" />
        </v-card-title>
        <v-card-text><LegendGrid link-base="/noeuds" /></v-card-text>
      </v-card>
    </v-dialog>

    <v-dialog v-model="shortcutsOpen" max-width="760" scrollable>
      <v-card>
        <v-card-title class="d-flex align-center">
          {{ t('Raccourcis', 'Shortcuts') }}
          <v-spacer />
          <v-btn icon="mdi-close" variant="text" size="small" :title="t('Fermer', 'Close')" @click="shortcutsOpen = false" />
        </v-card-title>
        <v-card-text><ShortcutsGrid /></v-card-text>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snack.show" :color="snack.color" :timeout="snack.action ? 10000 : snack.color === 'error' ? 3500 : 1800">
      {{ snack.text }}
      <template v-if="snack.action" #actions>
        <v-btn variant="text" @click="snack.action.run(), (snack.show = false)">{{ snack.action.label }}</v-btn>
      </template>
    </v-snackbar>
  </v-main>
</template>

<script setup>
import { computed, markRaw, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch, watchEffect } from 'vue';
import { useTheme } from 'vuetify';
import { Panel, VueFlow, useVueFlow } from '@vue-flow/core';
import { Background } from '@vue-flow/background';
import { ControlButton, Controls } from '@vue-flow/controls';
import AddMenu from '../components/AddMenu.vue';
import LegendGrid from '../components/LegendGrid.vue';
import ShortcutsGrid from '../components/ShortcutsGrid.vue';
import LangSwitch from '../components/LangSwitch.vue';
import LockIcon from '../components/LockIcon.vue';
import ChecksPanel from '../components/ChecksPanel.vue';
import CollectionsPanel from '../components/CollectionsPanel.vue';
import ImpactDialog from '../components/ImpactDialog.vue';
import ModelEditor from '../components/ModelEditor.vue';
import SourceNode from '../components/nodes/SourceNode.vue';
import TargetNode from '../components/nodes/TargetNode.vue';
import TransformNode from '../components/nodes/TransformNode.vue';
import GroupNode from '../components/nodes/GroupNode.vue';
import AliasNode from '../components/nodes/AliasNode.vue';
import LibraryNode from '../components/nodes/LibraryNode.vue';
import TypedEdge from '../components/nodes/TypedEdge.vue';
import { DATA_FILES_KEY, EDGE_INSERT_KEY, FIELD_ORIGIN_KEY, hoveredList, LIBRARIES_KEY, LIST_LINK_KEY, MODEL_LINK_KEY, OPEN_LIST_KEY, RESULTS_KEY, SCHEMA_LOCK_KEY, COMPOSITE_KEY } from '../components/nodes/shared';
import { askChoice, askConfirm, askText } from '../services/dialogs';
import { applyList, createList, libraryListNodes, listContent, listImpactOf, listOf, revertListNode, sameList } from '../services/valueLists';
import {
  applyModel,
  compositeContent,
  compositeOutput,
  createComposite,
  createModel,
  folderOf,
  clearLibrary,
  hooks as modelHooks,
  impactOf,
  MODEL_DRAG_TYPE,
  modelOf,
  refreshComposite,
  renameItem,
  revertNode,
  sameFields,
  sampleForSource,
  stripFields,
  usageCounts,
  usesComposite,
} from '../services/models';
import { checkDocument, describeProblem } from '../lib/conformity';
import { installDemo } from '../services/demo';
import { count, t } from '../lib/i18n';
import { allFields, fieldFromSocket, findChain, migrateFields, parseDocument, newField, setTreeCollapsed } from '../lib/fields';
import { autoLayout } from '../lib/layout';
import { fitGroup, GROUP_HEADER, groupAround, groupAt, groupsFirst, isGroup, newGroup, removeKeepingChildren, reparent } from '../lib/groups';
import { bypassPorts, cycleEdges, groupPort, portHandle, portsOf } from '../lib/groupPorts';
import { createsCycle, evaluateGraph, getSocket, originsOf } from '../lib/graph';
import { parseAliasHandle, resolveAliases } from '../lib/aliases';
import { librariesOf, LIBRARY_OUTPUT, LIBRARY_TABLE } from '../lib/libraries';
import { validateTargets } from '../lib/rules';
import { isRootCopy, SOURCE_DOC, syncMirrors, TARGET_REPEAT } from '../lib/structure';
import { initialParams, inputsOf, migrateGraphs, TRANSFORMS } from '../lib/transforms';
import { canConnect, isList, typeMismatch, uid } from '../lib/types';
import { download, exportFile, openFile } from '../services/files';
import { doc, markSaved, renameDocument } from '../services/document';
import { schemaImage } from '../services/image';
import {
  activeCollection,
  activeMapping,
  addCollection,
  addImportedLibrary,
  addImportedModels,
  allMappings,
  clearCollections,
  collectionFile,
  collectionNamed,
  replaceCollection,
  find,
  locate,
  firstMapping,
  insertMapping,
  isComposite,
  makeMapping,
  leafCount,
  leavesIn,
  mappingFile,
  readFile,
  restoreWorkspace,
  saveNow,
  workspace,
  workspaceFile,
} from '../services/collections';

const FLOW_ID = 'mapping';
const THEME_KEY = 'mapping-theme';
const SCHEMA_LOCKED_KEY = 'mapping-schema-locked';
const COLLECTIONS_OPEN_KEY = 'mapping-collections-open';

/** Panneau des collections affiché (mémorisé dans le navigateur). */
const collectionsOpen = ref(localStorage.getItem(COLLECTIONS_OPEN_KEY) !== '0');
watch(collectionsOpen, (open) => localStorage.setItem(COLLECTIONS_OPEN_KEY, open ? '1' : '0'));

const nodeTypes = {
  source: markRaw(SourceNode),
  target: markRaw(TargetNode),
  transform: markRaw(TransformNode),
  library: markRaw(LibraryNode),
  group: markRaw(GroupNode),
  alias: markRaw(AliasNode),
};
const edgeTypes = { typed: markRaw(TypedEdge) };

const {
  nodes,
  edges,
  setNodes,
  setEdges,
  addNodes,
  removeNodes,
  addEdges,
  removeEdges,
  updateEdge,
  updateNode,
  updateNodeData,
  updateNodeInternals,
  findNode,
  project,
  viewport,
  vueFlowRef,
  fitView,
  onConnect,
  onConnectStart,
  onConnectEnd,
  onEdgeUpdateStart,
  onEdgeUpdate,
  onEdgeUpdateEnd,
  onNodeContextMenu,
  onNodesInitialized,
} = useVueFlow(FLOW_ID);

// ── Thème ───────────────────────────────────────────────────

const theme = useTheme();
const isDark = computed(() => theme.global.current.value.dark);
function toggleTheme() {
  theme.global.name.value = isDark.value ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, theme.global.name.value);
}

// ── Verrouillage ────────────────────────────────────────────

/** Schéma verrouillé : ni ajout, ni déplacement, ni lien, ni modification des nœuds (le repli reste possible). */
const schemaLocked = ref(localStorage.getItem(SCHEMA_LOCKED_KEY) === '1');
provide(SCHEMA_LOCK_KEY, schemaLocked);
watch(schemaLocked, (locked) => {
  localStorage.setItem(SCHEMA_LOCKED_KEY, locked ? '1' : '0');
  if (locked) addMenu.value = null;
});

/** Groupe survolé pendant un glisser-déposer de nœuds. */
const dropGroup = ref(null);
/** Copies en cours de placement (voir « Dupliquer ») : `{ ids, tops: [{ id, dx, dy }] }`. */
const placing = ref(null);
/** Bord de groupe sous un lien en cours de tracé, où une entrée ou une sortie serait créée : `{ id, dir }`. */
const portDrop = ref(null);

// Propriétés d'affichage dérivées des données :
// - nœud verrouillé : ni déplaçable, ni supprimable (`undefined` laisse jouer le réglage global du schéma) ;
// - groupe replié : réduit à son en-tête, ses nœuds masqués et leurs liens non déplaçables (ils aboutissent à l'en-tête).
watch(
  () => [
    dropGroup.value,
    portDrop.value && `${portDrop.value.id}:${portDrop.value.dir}`,
    placing.value?.ids.join(','),
    nodes.value.map((n) => `${n.id}:${!!n.data.locked}:${!!n.data.collapsed}:${n.parentNode ?? ''}`).join('|'),
    edges.value.map((e) => e.id).join('|'),
  ],
  () => {
    const folded = new Set(nodes.value.filter((n) => isGroup(n) && n.data.collapsed).map((n) => n.id));
    for (const n of nodes.value) {
      const masked = folded.has(n.parentNode);
      // Un groupe passe au-dessus des nœuds libres (niveau 1, ses nœuds au niveau 2) ; un lien prend le niveau le
      // plus haut de ses deux nœuds (elevate-edges-on-select) : ceux d'un groupe restent visibles par-dessus son fond.
      n.zIndex = isGroup(n) ? 1 : undefined;
      n.draggable = n.data.locked || masked ? false : undefined;
      n.selectable = masked ? false : undefined;
      if (masked) n.selected = false;
      const moving = !!placing.value?.ids.includes(n.id);
      n.class = isGroup(n)
        ? {
            folded: !!n.data.collapsed,
            'drop-target': dropGroup.value === n.id,
            [`port-drop-${portDrop.value?.dir}`]: portDrop.value?.id === n.id,
            placing: moving,
          }
        : { masked, placing: moving };
    }
    const maskedNode = (id) => folded.has(findNode(id)?.parentNode);
    for (const e of edges.value) e.updatable = maskedNode(e.source) || maskedNode(e.target) ? false : undefined;
  },
  { immediate: true },
);

// ── Chargement et export ────────────────────────────────────

/**
 * Mapping ouvert : son nom (champ de la barre d'outils) est celui de l'élément de la collection, proposé aussi à
 * l'export et repris par les liens de partage.
 */
const current = reactive({
  get name() {
    return activeMapping()?.name ?? '';
  },
  set name(value) {
    const mapping = activeMapping();
    if (mapping) mapping.name = value;
  },
});
const legendOpen = ref(false);
const shortcutsOpen = ref(false);
/** Panneau de gauche (pour y lancer le renommage d'un nouveau mapping). */
const panelRef = ref(null);
const snack = reactive({ show: false, text: '', color: undefined, action: null });
/** Message en bas de l'écran ; `action` : bouton `{ label, run }` (ex. annuler). */
const notify = (text, color, action = null) => Object.assign(snack, { show: true, text, color, action });

/** Copie simple des nœuds (le groupe d'un nœud dans `parentNode`, la taille d'un groupe dans `style`). */
const plainNodes = () =>
  nodes.value.map(({ id, type, position, data, parentNode, style, selected }) => ({
    id,
    type,
    position: { x: position.x, y: position.y },
    data,
    parentNode,
    ...(type === 'group' && { style: { width: style?.width, height: style?.height } }),
    selected,
  }));

const serialize = () => ({
  nodes: plainNodes().map(({ selected: _, ...n }) => n),
  edges: edges.value.map(({ id, source, sourceHandle, target, targetHandle }) => ({ id, source, sourceHandle, target, targetHandle })),
});

/** Restructure les nœuds (groupes, suppression…) à partir de leur copie simple. */
const rebuild = (fn) => setNodes(groupsFirst(fn(plainNodes())));
const measuredSizes = () => new Map(nodes.value.map((n) => [n.id, { w: n.dimensions.width, h: n.dimensions.height }]));

let fitPending = false;
/** Affiche `graph` ; `fit` : cadre ensuite la vue sur tout le schéma. */
function load(graph, { fit = true } = {}) {
  const copy = JSON.parse(JSON.stringify(graph));
  for (const n of copy.nodes) if (n.data?.fields) n.data.fields = migrateFields(n.data.fields);
  migrateGraphs(copy);
  setNodes(groupsFirst(copy.nodes));
  setEdges(copy.edges.map((e) => ({ ...e, type: 'typed' })));
  fitPending = fit;
}
onNodesInitialized(() => {
  if (!fitPending) return;
  fitPending = false;
  fitView({ padding: 0.15 });
});

/** Copie du schéma affiché, détachée de l'éditeur, pour la ranger dans la collection. */
const snapshot = () => JSON.parse(JSON.stringify(serialize()));

/** Range le schéma affiché dans son élément de la collection (enregistrée ensuite dans le navigateur). */
let saveTimer;
function saveGraph(mapping = activeMapping()) {
  clearTimeout(saveTimer);
  if (!mapping) return;
  mapping.graph = snapshot();
}
// Écrit après chaque modification (avec un léger délai pendant les déplacements).
watch(
  [nodes, edges],
  () => {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveGraph, 300);
  },
  { deep: true },
);
// En quittant la page, rien d'encore en attente ne doit se perdre.
const flushOnUnload = () => {
  saveGraph();
  saveNow();
};
onMounted(() => window.addEventListener('beforeunload', flushOnUnload));
onBeforeUnmount(() => window.removeEventListener('beforeunload', flushOnUnload));

/** Affiche le flux ouvert de la collection, avec un historique d'annulation neuf. */
function openActive({ fit = true } = {}) {
  clearTimeout(historyTimer);
  Object.assign(history, { past: [], future: [], present: null, settling: false });
  load(activeMapping()?.graph ?? { nodes: [], edges: [] }, { fit });
}

// Les modèles de la bibliothèque modifient les flux enregistrés : le flux affiché y est d'abord rangé, puis rechargé.
modelHooks.flush = () => saveGraph();
modelHooks.reload = () => openActive({ fit: false });

// Changement de mapping dans la collection : le précédent est rangé tel qu'affiché, puis le nouveau est chargé.
// Après une restauration « tout remplacer », le schéma affiché appartient à l'ancien contenu : il n'est pas rangé.
let discardDisplayed = false;
watch(
  () => workspace.activeId,
  (id, previous) => {
    const before = !discardDisplayed && find(previous);
    discardDisplayed = false;
    // Modèle composite quitté sans passer par son bandeau : ses modifications sont enregistrées plutôt que perdues.
    const leftDirty = before && isComposite(before) && compositeWasDirty;
    if (before) saveGraph(before);
    else clearTimeout(saveTimer);
    if (leftDirty) refreshComposite(before);
    dataFiles.clear();
    nodeMenu.value = null;
    addMenu.value = null;
    openActive();
    startCompositeSession(previous);
  },
);

// ── Modèle composite ouvert ─────────────────────────────────
// Son schéma s'affiche à la place du mapping. Comme dans l'éditeur des modèles, les changements sont un brouillon
// (rangé au fil de l'eau dans le schéma) : ses champs et ses données ne changent, dans la bibliothèque et dans les
// mappings qui l'utilisent, qu'à « Enregistrer le modèle ». Fermer ramène au mapping d'où il a été ouvert.

/** `id` : modèle ouvert ; `returnTo` : mapping d'où il a été ouvert ; `saved` : version enregistrée de son schéma (JSON). */
const compositeSession = reactive({ id: null, returnTo: null, saved: '' });

/** Contenu d'un schéma qui compte pour le modèle (sans les positions ni la sélection). */
const graphKey = (g) =>
  JSON.stringify({
    nodes: g.nodes.map(({ id, type, data, parentNode }) => ({ id, type, data, parentNode })),
    edges: g.edges.map(({ source, sourceHandle, target, targetHandle }) => ({ source, sourceHandle, target, targetHandle })),
  });

function startCompositeSession(previous = null) {
  const item = activeMapping();
  if (!isComposite(item)) return Object.assign(compositeSession, { id: null, returnTo: null, saved: '' });
  if (compositeSession.id === item.id) return;
  const prev = previous ? find(previous) : null;
  compositeSession.returnTo = prev?.type === 'mapping' ? prev.id : isComposite(prev) ? compositeSession.returnTo : null;
  compositeSession.id = item.id;
  compositeSession.saved = JSON.stringify(serialize());
}

/** Le schéma affiché diffère de sa version enregistrée, ou les champs du modèle ne le suivent pas encore. */
const compositeDirty = computed(() => {
  const item = activeMapping();
  if (!isComposite(item) || compositeSession.id !== item.id) return false;
  const live = serialize();
  if (graphKey(live) !== graphKey(JSON.parse(compositeSession.saved))) return true;
  const content = compositeContent(live);
  return !sameFields(content.fields, item.fields) || content.sample !== item.sample;
});

// État avant un changement de schéma affiché (le calcul suit le schéma affiché : il faut le retenir avant).
let compositeWasDirty = false;
watch(compositeDirty, (dirty) => (compositeWasDirty = dirty));

const compositeUsageText = computed(() => {
  const n = compositeOpen.value ? (usageCounts().get(workspace.activeId) ?? 0) : 0;
  return n ? t(`utilisé par ${n} mapping`, `used by ${n} mapping${n > 1 ? 's' : ''}`) : t('utilisé par aucun mapping', 'used by no mapping');
});
const compositeReturnName = computed(() => (compositeSession.returnTo && find(compositeSession.returnTo)?.name) || '');

/** Enregistre le modèle composite : ses champs et ses données suivent son schéma, dans les mappings aussi. */
function saveComposite() {
  const item = activeMapping();
  if (!isComposite(item)) return;
  saveGraph();
  refreshComposite(item);
  compositeSession.saved = JSON.stringify(serialize());
  notify(t(`Modèle « ${item.name} » enregistré.`, `Model “${item.name}” saved.`), 'success');
}

/** Revient à la version enregistrée du schéma. */
function discardComposite() {
  const item = activeMapping();
  if (!isComposite(item)) return;
  clearTimeout(saveTimer);
  item.graph = JSON.parse(compositeSession.saved);
  openActive({ fit: false });
}

/** Avant de quitter un modèle composite modifié : l'enregistrer, abandonner les modifications, ou rester (`false`). */
async function leaveComposite() {
  if (!compositeDirty.value) return true;
  const choice = await askChoice({
    title: t('Modifications non enregistrées', 'Unsaved changes'),
    text: t('Le modèle composite ouvert a des modifications non enregistrées.', 'The open composite model has unsaved changes.'),
    choices: [
      { value: 'discard', label: t('Abandonner', 'Discard'), color: 'error' },
      { value: 'save', label: t('Enregistrer', 'Save'), color: 'primary' },
    ],
  });
  if (choice === 'save') saveComposite();
  else if (choice === 'discard') discardComposite();
  return !!choice;
}

/** Ferme le modèle composite : retour au mapping d'où il a été ouvert (le premier mapping sinon). */
async function closeComposite() {
  if (!(await leaveComposite())) return;
  const back = (compositeSession.returnTo && find(compositeSession.returnTo)) || firstMapping();
  if (back) workspace.activeId = back.id;
  else insertMapping(makeMapping());
}

// ── Historique (Ctrl+Z / Ctrl+Y) ────────────────────────────
// Un instantané (JSON du mapping) par modification, pris une fois l'action terminée (après un court délai, jamais
// au milieu d'un déplacement) ; l'interface (sélection, zoom) n'en fait pas partie.
const HISTORY_SIZE = 20;
const history = { past: [], future: [], present: null, settling: false };
let historyTimer;

function record() {
  clearTimeout(historyTimer);
  if (placing.value || nodes.value.some((n) => n.dragging)) return (historyTimer = setTimeout(record, 400));
  const s = JSON.stringify({ name: current.name, ...serialize() });
  // Juste après un retour en arrière, les ajustements automatiques (taille des groupes…) ne sont pas une action.
  if (history.settling || history.present === null) return Object.assign(history, { present: s, settling: false });
  if (s === history.present) return;
  history.past.push(history.present);
  if (history.past.length > HISTORY_SIZE) history.past.shift();
  history.present = s;
  history.future = [];
}
watch([nodes, edges, current], () => {
  clearTimeout(historyTimer);
  historyTimer = setTimeout(record, 400);
}, { deep: true });

function travel(from, to) {
  record(); // une modification encore en attente compte comme la dernière action
  if (!from.length) return;
  to.push(history.present);
  const s = from.pop();
  const { name, nodes: ns, edges: es } = JSON.parse(s);
  Object.assign(history, { present: s, settling: true });
  current.name = name;
  setNodes(groupsFirst(ns));
  setEdges(es.map((e) => ({ ...e, type: 'typed' })));
}
const undo = () => travel(history.past, history.future);
const redo = () => travel(history.future, history.past);

/**
 * Exporte un élément de la collection dans un fichier JSON dont l'emplacement est choisi dans l'explorateur :
 * un mapping seul, ou une collection (un dossier s'exporte comme une collection).
 */
async function exportItem(id) {
  saveGraph(); // le schéma affiché, même modifié à l'instant
  const item = find(id);
  if (!item) return;
  try {
    const text = item.type === 'mapping' ? mappingFile(id) : collectionFile(id);
    const name = await exportFile(text, `${item.name || (item.type === 'mapping' ? 'mapping' : 'collection')}.json`);
    if (name) notify(`${t('Exporté', 'Exported')} : ${name}`, 'success');
  } catch (e) {
    notify(`${t('Export impossible', 'Export failed')} : ${e.message}`, 'error');
  }
}

// ── Fichier de travail : Ouvrir, Télécharger ───────────

const DEFAULT_FILE = 'schemap.json';
watchEffect(() => {
  document.title = `${doc.name ?? t('Non sauvegardé', 'Not saved')}${doc.modified ? ' ●' : ''} — ScheMap`;
});

/** Le schéma affiché est celui d'un modèle composite de la bibliothèque. */
const compositeOpen = computed(() => isComposite(activeMapping()));
provide(COMPOSITE_KEY, compositeOpen);

/**
 * Élément affiché, pour la barre d'outils : mapping, modèle composite, ou modèle / liste ouvert dans l'éditeur de
 * la bibliothèque. `kind` : étiquette des éléments de la bibliothèque (rien pour un mapping) ; `folders` : ses
 * dossiers (« Pizzeria › Livraisons »).
 */
const shown = computed(() => {
  const id = editingModelId.value ?? workspace.activeId;
  const loc = id ? locate(id) : null;
  const folders = (loc?.path ?? []).map((p) => p.name).join(' › ');
  const path = (name) => [folders, name].filter(Boolean).join(' › ');
  if (editingModelId.value) {
    const list = loc?.item.type === 'valuelist';
    const kind = list ? t('Liste de valeurs', 'Value list') : t('Modèle', 'Model');
    return { kind, icon: list ? 'mdi-format-list-bulleted' : 'mdi-database-outline', folders, name: loc?.item.name ?? '', title: `${kind} : ${path(loc?.item.name ?? '')}` };
  }
  if (compositeOpen.value) {
    return {
      kind: t('Modèle composite', 'Composite model'),
      icon: 'mdi-database-cog-outline',
      folders,
      name: current.name,
      title: `${t('Modèle composite affiché', 'Displayed composite model')} : ${path(current.name)} — ${t('ses champs sont ceux de sa cible, et ses données ce qu’elle produit', 'its fields are those of its target, and its data what the target produces')}`,
    };
  }
  return { kind: null, icon: 'mdi-source-branch', folders, name: current.name, title: `${t('Mapping affiché', 'Displayed mapping')} : ${path(current.name)}` };
});

/** Nom du fichier téléchargé : à changer avant de télécharger (« .json » ajouté s'il manque). */
async function renameDocumentFile() {
  let name = await askText({ title: t('Nom du fichier', 'File name'), label: t('Nom du fichier téléchargé', 'Name of the downloaded file'), initial: doc.name ?? DEFAULT_FILE, okLabel: t('Renommer', 'Rename') });
  name = name?.trim();
  if (!name) return;
  if (!/\.json$/i.test(name)) name += '.json';
  renameDocument(name);
}

/** Télécharger : collections et bibliothèque dans un fichier JSON (le schéma affiché est d'abord rangé). */
function downloadDocument() {
  saveGraph();
  const name = doc.name ?? DEFAULT_FILE;
  download(workspaceFile(), name);
  markSaved(name, null);
  notify(`${t('Téléchargé', 'Downloaded')} : ${name}`, 'success');
}

/**
 * Ouvrir : un fichier sauvegardé remplace les collections et la bibliothèque (avec accord si le travail n'est pas
 * sauvegardé), et devient le fichier de travail. Un mapping, une collection ou un export de la bibliothèque
 * s'ajoute, comme avec l'import du panneau.
 */
async function openDocument() {
  if (editingModelId.value && !(await leaveModel())) return;
  try {
    const file = await openFile();
    if (!file) return;
    const content = readFile(file.text, file.name);
    if (!content.workspace) return addImported(content);
    if (
      doc.modified &&
      !(await askConfirm({
        title: t('Travail non sauvegardé', 'Unsaved work'),
        text: t(
          `Ouvrir « ${file.name} » remplace les collections et la bibliothèque actuelles, modifiées depuis la dernière sauvegarde. Continuer ?`,
          `Opening “${file.name}” replaces the current collections and library, changed since the last save. Continue?`,
        ),
        okLabel: t('Ouvrir', 'Open'),
        danger: true,
      }))
    )
      return;
    await applyWorkspace(content.workspace, { replace: true });
    // Le schéma rechargé est rangé tel qu'affiché (après le délai d'écriture) : l'empreinte est prise ensuite.
    await new Promise((r) => setTimeout(r, 400));
    saveGraph();
    markSaved(file.name, file.handle);
    notify(`${t('Ouvert', 'Opened')} : ${file.name}`, 'success');
  } catch (e) {
    notify(`${t('Ouverture impossible', 'Cannot open')} : ${e.message}`, 'error');
  }
}

/** Tout supprimer : collections, modèles et listes de valeurs ; il reste un mapping vide. */
async function clearAll() {
  const items = [...workspace.collections, ...workspace.library.items];
  const n = (type) => [...leavesIn(items, type)].length;
  const ok = await askConfirm({
    title: t('Tout supprimer ?', 'Delete everything?'),
    text: t(
      `${count(n('mapping'), 'mapping', 'mapping')}, ${count(n('model'), 'modèle', 'model')} et ${count(n('valuelist'), 'liste de valeurs', 'value list', 'listes de valeurs', 'value lists')} sont supprimés de ce navigateur. Téléchargez d’abord une sauvegarde pour les garder.`,
      `${count(n('mapping'), 'mapping', 'mapping')}, ${count(n('model'), 'modèle', 'model')} and ${count(n('valuelist'), 'liste de valeurs', 'value list', 'listes de valeurs', 'value lists')} are deleted from this browser. Download a backup first to keep them.`,
    ),
    okLabel: t('Tout supprimer', 'Delete everything'),
    danger: true,
  });
  if (!ok) return;
  await applyWorkspace({ collections: [], library: { items: [] }, activeId: null }, { replace: true });
  notify(t('Tout a été supprimé', 'Everything was deleted'), 'success');
}

/** Supprimer toutes les collections (bouton de l'onglet Mappings) ; la bibliothèque est gardée. */
async function confirmClearCollections() {
  const n = [...leavesIn(workspace.collections, 'mapping')].length;
  const ok = await askConfirm({
    title: t('Supprimer toutes les collections ?', 'Delete all collections?'),
    text: t(
      `${count(n, 'mapping', 'mapping')} et leurs dossiers sont supprimés de ce navigateur ; la bibliothèque est gardée. Téléchargez d’abord une sauvegarde pour les garder.`,
      `${count(n, 'mapping', 'mapping')} and their folders are deleted from this browser; the library is kept. Download a backup first to keep them.`,
    ),
    okLabel: t('Tout supprimer', 'Delete all'),
    danger: true,
  });
  if (!ok) return;
  discardDisplayed = true;
  clearCollections();
  await nextTick();
  discardDisplayed = false;
  notify(t('Collections supprimées', 'Collections deleted'), 'success');
}

/** Vider la bibliothèque (bouton de l'onglet Bibliothèque) ; les mappings gardent leurs copies. */
async function confirmClearLibrary() {
  const items = workspace.library.items;
  const models = [...leavesIn(items, 'model')].length;
  const lists = [...leavesIn(items, 'valuelist')].length;
  const ok = await askConfirm({
    title: t('Vider la bibliothèque ?', 'Empty the library?'),
    text: t(
      `${count(models, 'modèle', 'model')} et ${count(lists, 'liste de valeurs', 'value list', 'listes de valeurs', 'value lists')} sont supprimés de ce navigateur. Les mappings qui les utilisent gardent leurs champs et leurs valeurs, mais n’y sont plus reliés.`,
      `${count(models, 'modèle', 'model')} and ${count(lists, 'liste de valeurs', 'value list', 'listes de valeurs', 'value lists')} are deleted from this browser. Mappings that use them keep their fields and values, but are no longer linked to them.`,
    ),
    okLabel: t('Vider', 'Empty'),
    danger: true,
  });
  if (!ok) return;
  editingModelId.value = null;
  discardDisplayed = true;
  clearLibrary();
  await nextTick();
  discardDisplayed = false;
  notify(t('Bibliothèque vidée', 'Library emptied'), 'success');
}

/** Charge une sauvegarde complète (tout remplacer, ou l'ajouter) et affiche le mapping ouvert. */
async function applyWorkspace(saved, options) {
  editingModelId.value = null;
  saveGraph();
  discardDisplayed = !!options.replace;
  const n = restoreWorkspace(saved, options);
  openActive();
  await nextTick();
  discardDisplayed = false;
  dataFiles.clear();
  return n;
}

/** Restaure une sauvegarde complète importée depuis le panneau : tout remplacer, ou l'ajouter à ce qui existe. */
async function restore(saved) {
  const when = saved.savedAt ? new Date(saved.savedAt).toLocaleString() : null;
  const choice = await askChoice({
    title: t('Restaurer une sauvegarde complète', 'Restore a full backup'),
    text: t(
      `Sauvegarde${when ? ` du ${when}` : ''} : ${count(saved.collections.length, 'collection', 'collection')}. « Tout remplacer » efface les collections et la bibliothèque actuelles ; « Ajouter » les garde et y ajoute celles de la sauvegarde.`,
      `Backup${when ? ` of ${when}` : ''}: ${count(saved.collections.length, 'collection', 'collection')}. “Replace everything” erases the current collections and library; “Add” keeps them and adds those of the backup.`,
    ),
    choices: [
      { value: 'add', label: t('Ajouter', 'Add') },
      { value: 'replace', label: t('Tout remplacer', 'Replace everything'), color: 'warning' },
    ],
  });
  if (!choice) return;
  if (editingModelId.value && !(await leaveModel())) return;
  const replace = choice === 'replace';
  const n = await applyWorkspace(saved, { replace, folderName: t(`Sauvegarde${when ? ` du ${when}` : ''}`, `Backup${when ? ` of ${when}` : ''}`) });
  const what = `${count(n.collections, 'collection', 'collection')}, ${count(n.library, 'élément de bibliothèque', 'library item', 'éléments de bibliothèque', 'library items')}`;
  notify(replace ? t(`Sauvegarde restaurée (${what}).`, `Backup restored (${what}).`) : t(`Sauvegarde ajoutée (${what}).`, `Backup added (${what}).`), 'success');
}

/** Attend que le schéma affiché soit dessiné (nœuds mesurés), au plus une seconde et demie. */
function rendered() {
  return new Promise((resolve) => {
    const done = () => requestAnimationFrame(() => requestAnimationFrame(resolve));
    const timer = setTimeout(done, 1500);
    const { off } = onNodesInitialized(() => {
      clearTimeout(timer);
      off();
      done();
    });
  });
}

/** Image PNG de tout le schéma du mapping `id` (ouvert d'abord s'il ne l'est pas), enregistrée à l'emplacement choisi. */
async function exportImage(id = workspace.activeId) {
  try {
    if (id !== workspace.activeId) {
      const wait = rendered();
      workspace.activeId = id;
      await wait;
    }
    if (!nodes.value.length) return notify(t('Ce mapping est vide : aucune image à exporter.', 'This mapping is empty: no image to export.'), 'warning');
    const blob = await schemaImage(nodes.value, vueFlowRef.value);
    const name = await exportFile(blob, `${current.name || 'schema'}.png`, { image: true });
    if (name) notify(`${t('Image exportée', 'Image exported')} : ${name}`, 'success');
  } catch (e) {
    notify(`${t('Export de l’image impossible', 'Image export failed')} : ${e.message}`, 'error');
  }
}

/**
 * Ajoute ce qu'un fichier importé contient : un mapping, à côté du mapping ouvert ; une collection,
 * à la liste des collections (son premier mapping est ouvert).
 */
async function addImported({ collection, mapping, library, workspace: saved, models = [] }) {
  collectionsOpen.value = true;
  if (saved) return restore(saved);
  // Une collection du même nom existe déjà : la remplacer, garder les deux, ou ne rien importer.
  let replaced = null;
  const existing = collection && collectionNamed(collection.name);
  if (existing) {
    const n = leafCount(existing);
    const choice = await askChoice({
      title: t(`La collection « ${existing.name} » existe déjà`, `The collection “${existing.name}” already exists`),
      text: t(
        `La remplacer supprime ses ${count(n, 'mapping', 'mapping')} actuels au profit de ceux du fichier. Exportez-la d’abord pour la garder.`,
        `Replacing it deletes its current ${count(n, 'mapping', 'mapping')} in favor of those of the file. Export it first to keep it.`,
      ),
      choices: [
        { value: 'both', label: t('Garder les deux', 'Keep both') },
        { value: 'replace', label: t('Remplacer', 'Replace'), color: 'warning' },
      ],
    });
    if (!choice) return;
    if (choice === 'replace') replaced = existing;
  }
  if (library) {
    const n = addImportedLibrary(library);
    return notify(t(`${count(n, 'élément ajouté', 'item added', 'éléments ajoutés', 'items added')} à la bibliothèque.`, `${count(n, 'item', 'item')} added to the library.`), 'success');
  }
  // Modèles joints aux flux : ajoutés à la racine de la bibliothèque s'ils n'y sont pas déjà.
  const added = addImportedModels(models);
  const extra = added ? t(` et ${count(added, 'élément', 'item')} dans la bibliothèque`, ` and ${count(added, 'item', 'item')} in the library`) : '';
  if (mapping) {
    insertMapping(mapping);
    return notify(t(`Mapping « ${mapping.name} » ajouté à la collection « ${activeCollection().name} »${extra}.`, `Mapping « ${mapping.name} » added to the collection « ${activeCollection().name} »${extra}.`), 'success');
  }
  if (replaced) replaceCollection(replaced.id, collection);
  else addCollection(collection);
  const first = firstMapping(collection.items);
  if (first) workspace.activeId = first.id;
  const n = count(leafCount(collection), 'mapping', 'mapping');
  notify(
    replaced
      ? t(`Collection « ${collection.name} » remplacée (${n})${extra}.`, `Collection « ${collection.name} » replaced (${n})${extra}.`)
      : t(`Collection « ${collection.name} » ajoutée (${n})${extra}.`, `Collection « ${collection.name} » added (${n})${extra}.`),
    'success',
  );
}

/** Importe un fichier choisi dans l'explorateur (mapping ou collection). */
async function open() {
  try {
    const file = await openFile();
    if (!file) return;
    await addImported(readFile(file.text, file.name));
  } catch (e) {
    notify(`${t('Ouverture impossible', 'Cannot open')} : ${e.message}`, 'error');
  }
}

/** Nouveau mapping vide, rangé à côté du mapping ouvert. */
async function newMapping() {
  if (editingModelId.value && !(await leaveModel())) return;
  if (!(await leaveComposite())) return;
  editingModelId.value = null;
  const mapping = insertMapping(makeMapping());
  // Son nom se saisit tout de suite, dans le panneau de gauche.
  collectionsOpen.value = true;
  panelRef.value?.renameMapping(mapping.id);
}

/** Démo : un dossier « Démo » dans les mappings et dans la bibliothèque (voir services/demo.js). */
function loadDemo() {
  installDemo();
  notify(
    t(
      'Démo ajoutée : un dossier « Démo » dans les mappings (le mapping, ouvert) et dans la bibliothèque (une liste, deux modèles simples, un modèle composite).',
      'Demo added: a “Demo” folder in the mappings (the mapping, now open) and in the library (a list, two simple models, a composite model).',
    ),
    'success',
  );
}

openActive();
startCompositeSession();

// ── Bibliothèque : modèles et listes de valeurs ─────────────

/** Avertissement d'impact en cours (voir ImpactDialog) ; `askImpact` rend le choix : `apply`, `saveAs` ou `null`. */
const impactRequest = ref(null);
const askImpact = (request) =>
  new Promise((resolve) => {
    impactRequest.value = {
      ...request,
      resolve: (choice) => {
        impactRequest.value = null;
        resolve(choice);
      },
    };
  });

const sampleOfNode = (node) => (node.type === 'source' ? node.data.sample : undefined);

/** Nombre d'autres flux (que celui ouvert) qui utilisent chaque élément de la bibliothèque. */
const otherUsage = computed(() => {
  const counts = new Map();
  for (const { mapping } of allMappings()) {
    if (mapping.id === workspace.activeId) continue;
    const ids = mapping.graph.nodes.flatMap((n) => [n.data?.modelId, n.data?.listId]).filter(Boolean);
    for (const id of new Set(ids)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  return counts;
});

/**
 * Champs dont les références aux nœuds Liste de valeurs du flux reliés à la bibliothèque sont remplacées par l'id
 * de la liste partagée : c'est ainsi qu'un modèle désigne une liste, quel que soit le flux.
 */
function sharedRefs(fields) {
  const listIdOf = new Map(nodes.value.filter((n) => n.type === 'library' && n.data.listId).map((n) => [n.id, n.data.listId]));
  const walk = (list) =>
    list.map((f) => {
      const ref = f.format?.library;
      const next = listIdOf.has(ref) ? { ...f, format: { ...f.format, library: listIdOf.get(ref) } } : f;
      return f.children ? { ...next, children: walk(f.children) } : next;
    });
  return walk(fields);
}

/** Une liste vient d'être reliée à la bibliothèque : les champs du flux qui désignaient son nœud désignent la liste. */
function relinkFieldsToList(nodeId, listId) {
  for (const n of nodes.value) {
    if ((n.type !== 'source' && n.type !== 'target') || !allFields(n.data.fields).some((f) => f.format?.library === nodeId)) continue;
    const walk = (list) =>
      list.map((f) => {
        const next = f.format?.library === nodeId ? { ...f, format: { ...f.format, library: listId } } : f;
        return f.children ? { ...next, children: walk(f.children) } : next;
      });
    updateNodeData(n.id, { fields: walk(n.data.fields) });
  }
}

/** Les deux sortes d'éléments de la bibliothèque, et comment un nœud du flux s'y relie. */
const KINDS = {
  model: {
    key: 'modelId',
    itemOf: modelOf,
    diverged: (data) => !sameFields(sharedRefs(data.fields), modelOf(data).fields),
    content: (node) => ({ fields: stripFields(sharedRefs(node.data.fields)), sample: sampleOfNode(node) }),
    create: (name, node, folderId) => createModel(name, sharedRefs(node.data.fields), sampleOfNode(node), folderId),
    impact: (id, c, from) => impactOf(id, c.fields, from),
    apply: (id, c, from) => applyModel(id, c.fields, { sample: c.sample, from }),
    revert: revertNode,
    texts: {
      createTitle: t('Enregistrer dans la bibliothèque', 'Save to the library'),
      nameLabel: t('Nom du modèle', 'Model name'),
      created: (name) => t(`Modèle « ${name} » ajouté à la bibliothèque.`, `Model “${name}” added to the library.`),
      saveAsTitle: t('Enregistrer sous un nouveau modèle', 'Save as a new model'),
      variant: (origin, name) => t(`Nouveau modèle « ${name} » créé ; « ${origin} » n’a pas changé.`, `New model “${name}” created; “${origin}” did not change.`),
      changeTitle: (name) => t(`Modifier le modèle « ${name} » ?`, `Change the model “${name}”?`),
      saved: (name) => t(`Modèle « ${name} » enregistré.`, `Model “${name}” saved.`),
    },
  },
  list: {
    key: 'listId',
    itemOf: listOf,
    diverged: (data) => !sameList(data, listOf(data)),
    content: (node) => listContent(node.data),
    create: (name, node, folderId) => createList(name, node.data, folderId),
    impact: (id, c, from) => listImpactOf(id, c, from),
    apply: (id, c, from) => applyList(id, c, { from }),
    revert: revertListNode,
    texts: {
      createTitle: t('Enregistrer dans la bibliothèque', 'Save to the library'),
      nameLabel: t('Nom de la liste de valeurs', 'Value list name'),
      created: (name) => t(`Liste « ${name} » ajoutée à la bibliothèque.`, `List “${name}” added to the library.`),
      saveAsTitle: t('Enregistrer sous une nouvelle liste', 'Save as a new list'),
      variant: (origin, name) => t(`Nouvelle liste « ${name} » créée ; « ${origin} » n’a pas changé.`, `New list “${name}” created; “${origin}” did not change.`),
      changeTitle: (name) => t(`Modifier la liste « ${name} » ?`, `Change the list “${name}”?`),
      saved: (name) => t(`Liste « ${name} » enregistrée.`, `List “${name}” saved.`),
    },
  },
};

/** Nom proposé pour une variante : celui d'origine suivi de « (variante) », sans répéter le nom du nœud s'il est le même. */
const variantName = (origin, label) => (origin ? `${origin.name} ${t('(variante)', '(variant)')}` : label);

/** Lien d'un nœud du flux avec la bibliothèque (bandeau ModelLink, bouton « base de données + »), pour une sorte d'élément. */
function libraryLink(kindName) {
  const kind = KINDS[kindName];

  async function create(nodeId) {
    const node = findNode(nodeId);
    if (!node) return;
    const name = await askText({ title: kind.texts.createTitle, label: kind.texts.nameLabel, initial: node.data.label, okLabel: t('Enregistrer', 'Save') });
    if (!name) return;
    const item = kind.create(name, node, null);
    updateNodeData(nodeId, { [kind.key]: item.id });
    if (kindName === 'list') relinkFieldsToList(nodeId, item.id);
    notify(kind.texts.created(name), 'success');
  }

  async function saveAs(nodeId) {
    const node = findNode(nodeId);
    if (!node) return;
    const origin = kind.itemOf(node.data);
    const name = await askText({ title: kind.texts.saveAsTitle, label: kind.texts.nameLabel, initial: variantName(origin, node.data.label), okLabel: t('Créer', 'Create') });
    if (!name) return;
    const item = kind.create(name, node, origin ? folderOf(origin.id) : null);
    updateNodeData(nodeId, { [kind.key]: item.id });
    // Une variante de liste : les champs du flux qui désignaient ce nœud (ou l'ancienne liste) suivent la nouvelle.
    if (kindName === 'list') {
      relinkFieldsToList(nodeId, item.id);
      if (origin && !nodes.value.some((n) => n.data?.listId === origin.id)) relinkFieldsToList(origin.id, item.id);
    }
    notify(kind.texts.variant(origin?.name ?? '', name), 'success');
  }

  async function save(nodeId) {
    const node = findNode(nodeId);
    const item = kind.itemOf(node?.data);
    if (!item) return;
    const from = { mappingId: workspace.activeId, nodeId };
    const content = kind.content(node);
    const { changes, flows } = kind.impact(item.id, content, from);
    if (flows.length) {
      const choice = await askImpact({
        title: kind.texts.changeTitle(item.name),
        intro: t(
          'Cet élément de la bibliothèque est aussi utilisé ailleurs : la modification s’appliquera à tous ces mappings, sauf là où il a été modifié localement. Pour ne rien changer ailleurs, enregistrez-le sous un nouveau nom.',
          'It is also used elsewhere: the change will apply to all these mappings, except where it was changed locally. To change nothing elsewhere, save as a new item.',
        ),
        changes,
        flows,
        allowSaveAs: true,
        saveAsLabel: kind.texts.saveAsTitle,
        applyLabel: t('Appliquer à tous les mappings', 'Apply to all mappings'),
      });
      if (choice === 'saveAs') return saveAs(nodeId);
      if (choice !== 'apply') return;
    }
    kind.apply(item.id, content, from);
    notify(kind.texts.saved(item.name), 'success');
  }

  return {
    linkedId: (data) => data?.[kind.key],
    itemOf: kind.itemOf,
    diverged: kind.diverged,
    create,
    save,
    saveAs,
    revert: (nodeId) => kind.revert(workspace.activeId, nodeId),
    unlink: (nodeId) => updateNodeData(nodeId, { [kind.key]: undefined }),
    // Les champs d'un modèle composite viennent de son schéma : ils ne s'enregistrent pas depuis un flux.
    canSave: (item) => !isComposite(item),
    otherFlows: (id) => otherUsage.value.get(id) ?? 0,
  };
}

provide(MODEL_LINK_KEY, libraryLink('model'));
provide(LIST_LINK_KEY, libraryLink('list'));

/**
 * Origine des champs d'un modèle composite (préfixe affiché devant leur nom) : dans son schéma ouvert, pour sa cible ;
 * dans un flux, pour un nœud relié à un modèle composite (d'après le schéma enregistré de ce modèle).
 */
const fieldOrigins = computed(() => {
  const map = new Map();
  const fill = (nodeId, fields, graph, outputId) => {
    // Sous-champs repris d'un objet entier : ils viennent de la même source que leur champ.
    const parentOf = new Map();
    const out = graph.nodes.find((n) => n.id === outputId);
    for (const f of allFields(out?.data.fields ?? [])) {
      if (out.data.mirror && isRootCopy(f)) parentOf.set(f.id, SOURCE_DOC);
      else if (f.mirror) for (const c of allFields(f.children ?? [])) parentOf.set(c.id, f.id);
    }
    const origins = new Map();
    for (const f of allFields(fields)) {
      const names = originsOf(graph.nodes, graph.edges, outputId, parentOf.get(f.id) ?? f.id);
      if (names.length) origins.set(f.id, names.join(' + '));
    }
    map.set(nodeId, origins);
  };
  const live = { nodes: nodes.value, edges: edges.value };
  if (compositeOpen.value) {
    const out = compositeOutput(live);
    if (out) fill(out.id, out.data.fields, live, out.id);
  }
  for (const n of nodes.value) {
    const item = n.data?.modelId ? find(n.data.modelId) : null;
    if (!isComposite(item)) continue;
    const out = compositeOutput(item.graph);
    if (out) fill(n.id, n.data.fields, item.graph, out.id);
  }
  return map;
});
provide(FIELD_ORIGIN_KEY, (nodeId, fieldId) => fieldOrigins.value.get(nodeId)?.get(fieldId) ?? '');

const LOCKED_MESSAGE = () => t('Schéma verrouillé : déverrouillez-le (cadenas en bas à gauche) pour ajouter un nœud.', 'Schema locked: unlock it (padlock at the bottom left) to add a node.');

/** Position dans le schéma : là où un élément a été lâché (`screen`), sinon une fraction (`fx`, `fy`) de la vue. */
function flowPosition(screen, fx, fy) {
  const rect = vueFlowRef.value.getBoundingClientRect();
  return project(screen ? { x: screen.x - rect.left, y: screen.y - rect.top } : { x: rect.width * fx, y: rect.height * fy });
}

/** Nœud Liste de valeurs relié à une liste de la bibliothèque. */
const listNode = (list, position) => ({ id: uid('library'), type: 'library', position, data: { label: list.name, ...listContent(list), listId: list.id } });

/**
 * Ajoute un élément de la bibliothèque au flux ouvert : un modèle comme source ou comme cible, une liste comme nœud
 * Liste de valeurs. Les listes que désignent les champs d'un modèle ne sont pas ajoutées : elles sont contrôlées
 * depuis la bibliothèque ; un nœud n'est utile que pour un transcodage (sa sortie Table) ou ses valeurs. `screen` :
 * point de l'écran où le placer (là où il a été lâché).
 */
async function useModel(itemId, kind, screen = null) {
  const item = find(itemId);
  if (!item) return;
  // Le nœud s'ajoute au flux : celui-ci revient à l'écran.
  if (editingModelId.value) {
    if (!(await leaveModel())) return;
    editingModelId.value = null;
  }
  if (schemaLocked.value) return notify(LOCKED_MESSAGE(), 'warning');
  if (isComposite(activeMapping()) && usesComposite(itemId, workspace.activeId)) {
    return notify(
      t(`« ${item.name} » utilise ce modèle composite : il ne peut pas y être ajouté.`, `“${item.name}” uses this composite model: it cannot be added to it.`),
      'warning',
    );
  }
  if (item.type === 'valuelist') {
    addNodes([listNode(item, flowPosition(screen, 0.1, 0.6))]);
    return notify(t(`Liste « ${item.name} » ajoutée au mapping.`, `List “${item.name}” added to the mapping.`), 'success');
  }
  const position = flowPosition(screen, kind === 'source' ? 0.15 : 0.6, 0.25);
  const data = { label: item.name, fields: JSON.parse(JSON.stringify(item.fields)), modelId: itemId, ...(kind === 'source' && { sample: sampleForSource(item) }) };
  addNodes([{ id: uid(kind), type: kind, position, data }]);
  notify(
    kind === 'source'
      ? t(`Modèle « ${item.name} » ajouté au mapping comme source.`, `Model “${item.name}” added to the mapping as a source.`)
      : t(`Modèle « ${item.name} » ajouté au mapping comme cible.`, `Model “${item.name}” added to the mapping as a target.`),
    'success',
  );
}

/** Modèle glissé depuis le panneau et lâché sur le schéma : `{ id, x, y }` (écran), en attente du choix source / cible. */
const modelDrop = ref(null);
const isModelDrag = (e) => [...(e.dataTransfer?.types ?? [])].includes(MODEL_DRAG_TYPE);

function onModelDragOver(e) {
  if (!isModelDrag(e)) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'copy';
}

function onModelDrop(e) {
  if (!isModelDrag(e)) return;
  e.preventDefault();
  const id = e.dataTransfer.getData(MODEL_DRAG_TYPE);
  if (!id) return;
  if (schemaLocked.value) return notify(LOCKED_MESSAGE(), 'warning');
  // Une liste s'ajoute directement ; pour un modèle, on choisit source ou cible.
  if (find(id)?.type === 'valuelist') return useModel(id, 'library', { x: e.clientX, y: e.clientY });
  modelDrop.value = { id, x: e.clientX, y: e.clientY };
}

function dropModelAs(kind) {
  const { id, x, y } = modelDrop.value;
  modelDrop.value = null;
  useModel(id, kind, { x, y });
}

// ── Éditeur de la bibliothèque ──────────────────────────────
// Un modèle ou une liste s'ouvre à la place du flux, sur son propre canevas (ModelEditor) ; le flux reste en mémoire.

/** Élément de la bibliothèque ouvert dans son éditeur (`null` : le flux est affiché). */
const editingModelId = ref(null);
const modelEditorRef = ref(null);

/** Quitter l'élément ouvert : avec accord s'il a des modifications non enregistrées. */
const leaveModel = async () =>
  !modelEditorRef.value?.dirty ||
  askConfirm({
    title: t('Modifications non enregistrées', 'Unsaved changes'),
    text: t('L’élément de la bibliothèque ouvert a des modifications non enregistrées. Les abandonner ?', 'The open library item has unsaved changes. Discard them?'),
    okLabel: t('Abandonner', 'Discard'),
    danger: true,
  });

async function editModel(id) {
  // Un modèle composite s'ouvre comme un flux : son schéma.
  // Déjà affiché, sauf si un modèle ou une liste est ouvert par-dessus : on y revient alors.
  if (isComposite(find(id))) return id === workspace.activeId && !editingModelId.value ? undefined : openFlow(id);
  if (!(await leaveComposite())) return;
  if (id === editingModelId.value || !(await leaveModel())) return;
  saveGraph();
  nodeMenu.value = null;
  addMenu.value = null;
  editingModelId.value = id;
}

async function closeModelEditor() {
  if (!(await leaveModel())) return;
  editingModelId.value = null;
}

/**
 * Nouveau modèle composite dans la bibliothèque (dans le dossier `folderId`), vide ou copié du mapping `fromId` ;
 * son schéma s'ouvre aussitôt.
 */
async function newComposite(folderId = null, fromId = null) {
  if (fromId) saveGraph();
  const from = fromId ? find(fromId) : null;
  if (from && !compositeOutput(from.graph)) {
    return notify(t('Ce mapping n’a pas de cible : c’est elle qui donne les champs du modèle composite.', 'This mapping has no target: it gives the fields of the composite model.'), 'warning');
  }
  const name = await askText({
    title: t('Nouveau modèle composite', 'New composite model'),
    label: t('Nom du modèle composite', 'Composite model name'),
    initial: from ? from.name : t('Modèle composite', 'Composite model'),
    okLabel: t('Créer', 'Create'),
  });
  if (!name) return;
  const item = createComposite(name, from?.graph ?? null, folderId);
  await openFlow(item.id);
  notify(
    t(
      `Modèle composite « ${name} » créé : ajoutez ses sources (glissez des modèles), reliez-les à sa cible (« Rechercher par clé » pour une jointure).`,
      `Composite model “${name}” created: add its sources (drag models), link them to its target (“Look up by key” for a join).`,
    ),
    'success',
  );
}

/** Ouvre un flux de la collection (et ferme l'éditeur de la bibliothèque s'il était ouvert). */
async function openFlow(id) {
  if (editingModelId.value && !(await leaveModel())) return;
  if (id !== workspace.activeId && !(await leaveComposite())) return;
  editingModelId.value = null;
  // Sans id : seulement revenir au mapping (un nouveau mapping vient d'être ouvert par le panneau).
  if (id) workspace.activeId = id;
}

// Élément supprimé pendant qu'il est ouvert : retour au flux.
watch(
  () => editingModelId.value && !find(editingModelId.value),
  (gone) => gone && (editingModelId.value = null),
);

async function saveEditedModel(payload) {
  const id = editingModelId.value;
  const result = await commitLibraryEdit(id, payload);
  if (result === 'applied') modelEditorRef.value?.reload();
  else if (result?.created) editingModelId.value = result.created; // la variante créée s'ouvre à sa place
}

/**
 * Enregistre une modification faite dans la bibliothèque (`payload` : `{ name, fields, sample }` pour un modèle,
 * `{ name, list }` pour une liste). Si le contenu change et que des flux l'utilisent, avertit d'abord. Rend
 * `applied`, `{ created }` (enregistré sous un nouvel élément) ou `null` (annulé).
 */
async function commitLibraryEdit(id, payload) {
  const item = find(id);
  if (!item) return null;
  const isList = item.type === 'valuelist';
  const kind = KINDS[isList ? 'list' : 'model'];
  const content = isList ? payload.list : { fields: payload.fields, sample: payload.sample };
  const changed = isList ? !sameList(content, item) : !sameFields(content.fields, item.fields);
  const { changes, flows } = kind.impact(id, content, null);
  if (flows.length && changed) {
    const choice = await askImpact({
      title: kind.texts.changeTitle(item.name),
      intro: t(
        'Cet élément de la bibliothèque est utilisé par des mappings : la modification s’y appliquera, sauf là où il a été modifié localement.',
        'It is used by mappings: the change will apply to them, except where it was changed locally.',
      ),
      changes,
      flows,
      allowSaveAs: true,
      saveAsLabel: kind.texts.saveAsTitle,
      applyLabel: t('Appliquer', 'Apply'),
    });
    if (choice === 'saveAs') {
      const name = await askText({ title: kind.texts.saveAsTitle, label: kind.texts.nameLabel, initial: variantName(item, payload.name), okLabel: t('Créer', 'Create') });
      if (!name) return null;
      const created = isList ? createList(name, content, folderOf(id)) : createModel(name, content.fields, content.sample, folderOf(id));
      notify(kind.texts.variant(item.name, name), 'success');
      return { created: created.id };
    }
    if (choice !== 'apply') return null;
  }
  if (payload.name && payload.name !== item.name) renameItem(id, payload.name);
  if (isList) applyList(id, content);
  else applyModel(id, content.fields, { sample: content.sample });
  notify(kind.texts.saved(item.name), 'success');
  return 'applied';
}

// ── Évaluation ──────────────────────────────────────────────

/**
 * Fichiers de données déposés sur les sources (nœud → `{ name, doc }` ou `{ name, error }`) : ils remplacent
 * les valeurs du modèle de données pour le calcul, sans toucher au modèle. Gardés en mémoire seulement (ni sauvegardés ni exportés).
 */
const dataFiles = reactive(new Map());
provide(DATA_FILES_KEY, {
  get: (id) => dataFiles.get(id),
  load(id, { name, text }) {
    try {
      dataFiles.set(id, { name, doc: markRaw(parseDocument(text)) });
    } catch (e) {
      dataFiles.set(id, { name, error: `${t('JSON invalide', 'Invalid JSON')} : ${e.message}` });
    }
  },
  clear: (id) => dataFiles.delete(id),
});

/** Conformité de chaque fichier de données au modèle de sa source, au format des contrôles. */
function checkDataFiles() {
  const byNode = new Map();
  const list = [];
  for (const [id, file] of dataFiles) {
    const node = findNode(id);
    if (node?.type !== 'source') continue;
    const issues = new Map();
    const problems = file.error
      ? [{ level: 'error', fieldId: null, path: '', message: file.error, count: 1 }]
      : checkDocument(node.data.fields, file.doc, libraries.value);
    for (const p of problems) {
      const issue = { level: p.level, message: `${t('Fichier', 'File')} : ${p.path ? `${p.path} — ` : ''}${describeProblem(p)}` };
      const key = p.fieldId ?? '';
      issues.set(key, [...(issues.get(key) ?? []), issue]);
      list.push({ nodeId: id, fieldId: key, path: `${node.data.label} › ${file.name}${p.path ? ` › ${p.path}` : ''}`, level: p.level, message: describeProblem(p) });
    }
    byNode.set(id, issues);
  }
  return { byNode, list };
}

/** Bibliothèques de valeurs du schéma (nœuds Bibliothèque), pour les règles et les contrôles des champs. */
/** Listes de la bibliothèque sans nœud dans le flux : les champs qui les désignent sont contrôlés quand même. */
const sharedLists = computed(() => libraryListNodes(new Set(nodes.value.map((n) => n.type === 'library' && n.data.listId).filter(Boolean))));
const libraries = computed(() => librariesOf([...nodes.value, ...sharedLists.value]));
provide(LIBRARIES_KEY, libraries);

const results = computed(() => {
  const docs = new Map([...dataFiles].filter(([, f]) => f.doc).map(([id, f]) => [id, f.doc]));
  const targets = validateTargets(nodes.value, edges.value, sharedLists.value);
  const files = checkDataFiles();
  return {
    ...evaluateGraph(nodes.value, edges.value, docs),
    issues: { byNode: new Map([...targets.byNode, ...files.byNode]), list: [...files.list, ...targets.list] },
  };
});
provide(RESULTS_KEY, results);

/**
 * Objets entiers : un champ cible Objet ou Liste d'objets relié au document d'une source (éventuellement via
 * « Retirer des champs ») en reprend la structure, tenue à jour ici (voir lib/structure.js). Les liens vers des
 * sous-champs remplacés sont retirés.
 */
const mirrorChanges = computed(() => syncMirrors(nodes.value, edges.value));
watch(
  mirrorChanges,
  (changes) => {
    for (const [id, change] of changes) {
      const kept = new Set([SOURCE_DOC, TARGET_REPEAT, ...allFields(change.fields).map((f) => f.id)]);
      const gone = edges.value.filter((e) => e.target === id && !kept.has(e.targetHandle));
      if (gone.length) removeEdges(gone);
      updateNodeData(id, { fields: change.fields, mirror: change.mirror || undefined });
      nextTick(() => updateNodeInternals([id]));
    }
  },
  { immediate: true },
);

/** Centre la vue sur un nœud (clic sur un problème du panneau Contrôles) et le sélectionne. */
function focusNode(id) {
  const node = findNode(id);
  if (!node) return;
  for (const n of nodes.value) n.selected = n.id === id;
  fitView({ nodes: [id], padding: 0.4, maxZoom: 1.2, duration: 300 });
}

/**
 * Affiche la liste de valeurs `lib` d'un champ : son nœud s'il est dans le schéma ouvert, sinon la liste partagée,
 * ouverte dans la bibliothèque.
 */
function showList(lib) {
  if (!editingModelId.value && findNode(lib.id)?.type === 'library') return focusNode(lib.id);
  const id = lib.listId ?? lib.id;
  if (find(id)?.type === 'valuelist') return editModel(id);
  notify(t(`La liste « ${lib.label} » n’est pas dans la bibliothèque.`, `The list “${lib.label}” is not in the library.`), 'warning');
}
provide(OPEN_LIST_KEY, showList);

/** Touche L : affiche la liste du champ survolé, s'il se réfère à une liste de valeurs. */
function showHoveredList(e) {
  if (!hoveredList.current || e.ctrlKey || e.metaKey || e.altKey || e.key.toLowerCase() !== 'l' || isEditable(e.target)) return false;
  e.preventDefault();
  hoveredList.current();
  return true;
}

// ── Liens ───────────────────────────────────────────────────

/** Lien en cours de tirage ; lâché dans le vide, il est raccordé au nœud choisi dans le menu d'ajout. */
let pending = null;
let connected = false;
/** Lien attrapé par une extrémité pour être déplacé. */
let updating = null;

function isValidConnection(c) {
  if (c.source === c.target) return false;
  const from = getSocket(findNode(c.source), c.sourceHandle, 'source');
  const to = getSocket(findNode(c.target), c.targetHandle, 'target');
  // Tous les types se relient : un écart de type est signalé par les contrôles.
  if (!from || !to) return false;
  if (!portSidesOk(c)) return false;
  // Un renvoi compte comme son original : pas de boucle en passant par lui. Chaque entrée ou sortie de groupe compte
  // comme un nœud à part.
  const real = resolveAliases(nodes.value, [...edges.value, { ...c, id: '__probe' }]);
  const all = cycleEdges(real.nodes, real.edges);
  const probe = all.find((e) => e.id === '__probe');
  if (!probe) return false;
  return !createsCycle(all.filter((e) => e.id !== '__probe'), probe.source, probe.target, updating?.id);
}

/**
 * Entrée de groupe : alimentée de l'extérieur, elle alimente des nœuds du groupe. Sortie : l'inverse.
 * (Le socket extérieur est sur le cadre ; l'intérieur, tourné vers les nœuds du groupe.)
 */
function portSidesOk(c) {
  const ok = (groupId, handle, otherId) => {
    const p = groupPort(findNode(groupId), handle);
    if (!p) return true;
    return (findNode(otherId)?.parentNode === groupId) === p.inner;
  };
  return ok(c.source, c.sourceHandle, c.target) && ok(c.target, c.targetHandle, c.source);
}

/**
 * Crée un renvoi vers le bloc ou le groupe `refId` : il suit la souris, un clic le dépose (Échap ou clic droit
 * annule), comme une copie (voir « Dupliquer »).
 */
function createAlias(refId) {
  if (schemaLocked.value || placing.value) return;
  const at = toFlow(mouse.value);
  const alias = { id: uid('alias'), type: 'alias', position: { x: at.x, y: at.y }, data: { refId } };
  for (const n of nodes.value) n.selected = false;
  addNodes([alias]);
  placing.value = { ids: [alias.id], tops: [{ id: alias.id, dx: 0, dy: 0, group: false }] };
  window.addEventListener('pointermove', onPlacingMove);
  window.addEventListener('pointerdown', onPlacingDown, true);
}

const edgesInto = (target, targetHandle) => edges.value.filter((e) => e.target === target && e.targetHandle === targetHandle);

/** Une entrée n'accepte qu'un seul lien : le nouveau remplace l'ancien. */
function connect(c) {
  removeEdges(edgesInto(c.target, c.targetHandle));
  addEdges([{ id: uid('e'), type: 'typed', source: c.source, sourceHandle: c.sourceHandle, target: c.target, targetHandle: c.targetHandle }]);
}

onConnectStart(({ nodeId, handleId, handleType }) => {
  pending = { nodeId, handleId, side: handleType };
  connected = false;
  window.addEventListener('pointermove', showPortDrop);
});

// ── Entrées et sorties de groupe ────────────────────────────

/**
 * Bord d'un groupe déplié sous le point `client` (écran) : `{ group, dir }`, `dir` valant `in` (bord gauche) ou
 * `out` (bord droit), à condition que le lien en cours `p` puisse y créer une entrée ou une sortie :
 * - entrée : un socket d'entrée d'un nœud du groupe, ou un socket de sortie d'un nœud extérieur ;
 * - sortie : un socket de sortie d'un nœud du groupe, ou un socket d'entrée d'un nœud extérieur.
 */
function portDropAt(p, client) {
  const at = toFlow(client);
  const tol = 14 / (viewport.value.zoom || 1);
  const start = findNode(p.nodeId);
  if (!start || isGroup(start) || schemaLocked.value) return null;
  for (const g of [...nodes.value].reverse()) {
    if (!isGroup(g) || g.data.collapsed || g.data.locked) continue;
    const { x, y } = g.computedPosition;
    const { width: w, height: h } = g.dimensions;
    if (at.y < y + GROUP_HEADER || at.y > y + h) continue;
    const dir = Math.abs(at.x - x) <= tol ? 'in' : Math.abs(at.x - (x + w)) <= tol ? 'out' : null;
    if (!dir) continue;
    const inside = start.parentNode === g.id;
    const wanted = dir === 'in' ? (inside ? 'target' : 'source') : inside ? 'source' : 'target';
    return p.side === wanted ? { group: g, dir, inside } : null;
  }
  return null;
}

/** Pendant le tracé d'un lien : le bord du groupe où une entrée ou une sortie serait créée est mis en évidence. */
function showPortDrop(e) {
  const hit = pending && portDropAt(pending, { x: e.clientX, y: e.clientY });
  if ((hit?.group.id ?? null) !== (portDrop.value?.id ?? null) || hit?.dir !== portDrop.value?.dir) portDrop.value = hit ? { id: hit.group.id, dir: hit.dir } : null;
}
function clearPortDrop() {
  window.removeEventListener('pointermove', showPortDrop);
  portDrop.value = null;
}

/**
 * Lien lâché sur le bord d'un groupe : crée l'entrée ou la sortie, nommée d'après le socket de départ, et la relie.
 * Depuis un nœud du groupe, ses liens avec l'extérieur passent désormais par elle.
 */
function createPort(p, { group, dir, inside }) {
  const start = findNode(p.nodeId);
  const viaAlias = start.type === 'alias' ? parseAliasHandle(p.handleId) : null;
  const label = (viaAlias ? getSocket(findNode(viaAlias.nodeId), viaAlias.handle, 'source') : getSocket(start, p.handleId, p.side))?.name ?? '';
  const port = { id: uid('p'), label };
  const all = portsOf(group);
  updateNodeData(group.id, { ports: { ...all, [dir]: [...all[dir], port] } });
  const g = group.id;
  const link = (source, sourceHandle, target, targetHandle) => ({ source, sourceHandle, target, targetHandle });
  const outside = (id) => findNode(id)?.parentNode !== g && id !== g;
  const links = [];
  const drop = [];
  if (dir === 'in' && inside) {
    // Entrée d'un nœud du groupe : ce qui l'alimentait de l'extérieur passe par la nouvelle entrée.
    const before = edgesInto(p.nodeId, p.handleId)[0];
    if (before && outside(before.source)) links.push(link(before.source, before.sourceHandle, g, portHandle.inOuter(port.id)));
    links.push(link(g, portHandle.inInner(port.id), p.nodeId, p.handleId));
  } else if (dir === 'in') {
    links.push(link(p.nodeId, p.handleId, g, portHandle.inOuter(port.id)));
  } else if (inside) {
    // Sortie d'un nœud du groupe : ses liens vers l'extérieur partent désormais de la nouvelle sortie.
    links.push(link(p.nodeId, p.handleId, g, portHandle.outInner(port.id)));
    for (const e of edges.value) {
      if (e.source !== p.nodeId || e.sourceHandle !== p.handleId || !outside(e.target)) continue;
      drop.push(e.id);
      links.push(link(g, portHandle.outOuter(port.id), e.target, e.targetHandle));
    }
  } else {
    links.push(link(g, portHandle.outOuter(port.id), p.nodeId, p.handleId));
  }
  removeEdges(drop);
  nextTick(() => {
    updateNodeInternals([g]);
    for (const l of links) connect(l);
  });
}

onConnect((c) => {
  connected = true;
  connect(c);
});

/** Copie d'un champ source pour une cible : mêmes nom, type, règles et sous-champs, avec de nouveaux ids. */
function copyField({ collapsed: _, mirror: __, ...f }) {
  return { ...f, id: uid('f'), ...(f.children && { children: f.children.map(copyField) }) };
}

/** Nom libre parmi `siblings` : `nom`, sinon `nom_2`, `nom_3`… */
function freeName(name, siblings) {
  const taken = new Set(siblings.map((f) => f.name));
  let next = name;
  for (let i = 2; taken.has(next); i++) next = `${name}_${i}`;
  return next;
}

/**
 * Lien lâché sur « + Ajouter un champ » d'une cible : le champ est créé à la racine de la cible, avec les infos du
 * socket de départ (le champ source lui-même s'il en vient), puis relié.
 */
function connectToNewField(p, el) {
  const target = findNode(el.closest('.vue-flow__node')?.dataset.id);
  if (p.side !== 'source' || target?.type !== 'target' || target.id === p.nodeId) return false;
  // Depuis un renvoi : le champ est décrit d'après la sortie d'origine (le lien, lui, part du renvoi).
  const viaAlias = findNode(p.nodeId)?.type === 'alias' ? parseAliasHandle(p.handleId) : null;
  const from = viaAlias ? findNode(viaAlias.nodeId) : findNode(p.nodeId);
  const handle = viaAlias ? viaAlias.handle : p.handleId;
  const socket = getSocket(from, handle, 'source');
  if (!socket) return false;
  const chain = from.type === 'source' && handle !== SOURCE_DOC ? findChain(from.data.fields, handle) : null;
  const base = chain
    ? copyField(chain.at(-1))
    : handle === SOURCE_DOC
      ? { id: uid('f'), name: socket.name, type: 'object', children: [] }
      : fieldFromSocket(socket.name, socket.type);
  const field = { ...base, name: freeName(base.name.replace(/\s+/g, '_'), target.data.fields) };
  updateNodeData(target.id, { fields: [...target.data.fields, field] });
  nextTick(() => {
    updateNodeInternals([target.id]);
    connect({ source: p.nodeId, sourceHandle: p.handleId, target: target.id, targetHandle: field.id });
  });
  return true;
}

onConnectEnd((event) => {
  const p = pending;
  pending = null;
  clearPortDrop();
  if (connected || updating || !p || !event) return;
  const point = 'changedTouches' in event ? event.changedTouches[0] : event;
  const border = portDropAt(p, { x: point.clientX, y: point.clientY });
  if (border) return createPort(p, border);
  const addButton = !schemaLocked.value && event.target.closest?.('.add-field:not(.unused-note)');
  if (addButton && connectToNewField(p, addButton)) return;
  if (event.target.closest?.('.vue-flow__node, .vue-flow__panel, .vue-flow__controls')) return;
  const socket = getSocket(findNode(p.nodeId), p.handleId, p.side);
  if (!socket) return;
  const { clientX, clientY } = 'changedTouches' in event ? event.changedTouches[0] : event;
  addMenu.value = { x: clientX, y: clientY, pending: { ...p, socket } };
});

onEdgeUpdateStart(({ edge }) => (updating = { id: edge.id, done: false }));

onEdgeUpdate(({ edge, connection }) => {
  updating.done = true;
  removeEdges(edgesInto(connection.target, connection.targetHandle).filter((e) => e.id !== edge.id));
  updateEdge(edge, connection);
});

// Lien attrapé puis lâché dans le vide = déconnexion.
onEdgeUpdateEnd(({ edge }) => {
  if (updating && !updating.done) removeEdges([edge.id]);
  updating = null;
});

// ── Ajout de nœuds ──────────────────────────────────────────

/** Menu d'ajout ouvert à `{ x, y }` (écran), avec éventuellement un lien en attente. */
const addMenu = ref(null);
const mouse = ref({ x: 300, y: 200 });

/** Menu d'ajout sous le bouton flottant, aligné sur son bord droit (le menu fait environ 320 px de large). */
function openAddMenuBelow(e) {
  const r = e.currentTarget.getBoundingClientRect();
  addMenu.value = { x: Math.max(8, r.right - 320), y: r.bottom + 6 };
}

function onPaneContextMenu(e) {
  e.preventDefault();
  nodeMenu.value = null;
  if (!schemaLocked.value) addMenu.value = { x: e.clientX, y: e.clientY };
}

function pick(kind) {
  const { x, y, pending: link, insert } = addMenu.value;
  addMenu.value = null;
  if (insert) addOnEdge(kind, { x, y }, insert);
  else addNode(kind, { x, y }, link);
}

function addNode(kind, screen, link) {
  const rect = vueFlowRef.value.getBoundingClientRect();
  const position = project({ x: screen.x - rect.left, y: screen.y - rect.top });
  if (kind === 'group') {
    rebuild((ns) => [...ns.map((n) => ({ ...n, selected: false })), { ...newGroup(position), selected: true }]);
    return;
  }
  if (link?.side === 'target') position.x -= 260;
  const id = uid(kind === 'source' || kind === 'target' || kind === 'library' ? kind : 'n');
  let node;
  let handle;

  if (kind === 'source' || kind === 'target') {
    // Tiré depuis le bon côté : on crée directement le champ correspondant.
    const matches = link && (kind === 'source') === (link.side === 'target');
    const field = matches ? fieldFromSocket(link.socket.name.replace(/\s+/g, '_').toLowerCase(), link.socket.type) : newField([], 'id');
    node =
      kind === 'source'
        ? { id, type: 'source', position, data: { label: t('Nouvelle source', 'New source'), fields: [field], sample: '{}' } }
        : { id, type: 'target', position, data: { label: t('Nouvelle cible', 'New target'), fields: [field] } };
    if (matches) handle = field.id;
  } else if (kind === 'library') {
    // Tirée depuis une entrée objet (la Table d'un Transcoder) : une table de correspondance ; sinon sa liste de valeurs.
    const table = link?.side === 'target' && link.socket.type === 'object';
    node = { id, type: 'library', position, data: { label: t('Nouvelle liste de valeurs', 'New value list'), item: 'string', values: [], ...(table && { mapped: true, outItem: 'string', targets: [] }) } };
    if (link?.side === 'target') handle = table ? LIBRARY_TABLE : LIBRARY_OUTPUT;
  } else {
    const def = TRANSFORMS[kind];
    node = { id, type: 'transform', position, data: { kind, params: initialParams(TRANSFORMS[kind]), values: {} } };
    if (link) {
      const candidates = link.side === 'source' ? def.inputs : def.outputs;
      const ok = (s) => (link.side === 'source' ? canConnect(link.socket.type, s.type) : canConnect(s.type, link.socket.type));
      // Une liste se branche de préférence sur une entrée liste (et inversement).
      handle = (candidates.find((s) => ok(s) && isList(s.type) === isList(link.socket.type)) ?? candidates.find(ok))?.id;
    }
  }

  for (const n of nodes.value) n.selected = false;
  addNodes([{ ...node, selected: true }]);
  if (link && handle) {
    connect(
      link.side === 'source'
        ? { source: link.nodeId, sourceHandle: link.handleId, target: id, targetHandle: handle }
        : { source: id, sourceHandle: handle, target: link.nodeId, targetHandle: link.handleId },
    );
  }
}

const isEditable = (el) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

function onKeydown(e) {
  const key = e.key.toLowerCase();
  const ctrl = e.ctrlKey || e.metaKey;
  // Éditeur de modèles ouvert : les raccourcis du flux ne s'appliquent pas (Ctrl S enregistre le modèle).
  if (editingModelId.value) {
    if (ctrl && key === 's' && !e.shiftKey) {
      e.preventDefault();
      modelEditorRef.value?.save();
    } else if (ctrl && key === 's') {
      e.preventDefault();
      downloadDocument();
    } else if (ctrl && key === 'o') {
      e.preventDefault();
      openDocument();
    } else if (e.key === '?' && !isEditable(e.target)) {
      shortcutsOpen.value = true;
    } else {
      showHoveredList(e);
    }
    return;
  }
  if (ctrl && (key === 's' || key === 'o')) {
    e.preventDefault();
    if (key === 'o') openDocument();
    else downloadDocument();
    return;
  }
  if (placing.value && key === 'escape') return endPlacing(false);
  if (isEditable(e.target)) return;
  if (e.key === '?') {
    e.preventDefault();
    shortcutsOpen.value = true;
    return;
  }
  if (showHoveredList(e)) return;
  if (schemaLocked.value) {
    if (ctrl && (key === 'z' || key === 'y')) {
      e.preventDefault();
      notify(t('Schéma verrouillé : déverrouillez-le (cadenas en bas à gauche) pour annuler ou rétablir.', 'Schema locked: unlock it (padlock at the bottom left) to undo or redo.'), 'warning');
    } else if (e.shiftKey && key === 'a') {
      e.preventDefault();
      notify(t('Schéma verrouillé : déverrouillez-le (cadenas en bas à gauche) pour ajouter un nœud.', 'Schema locked: unlock it (padlock at the bottom left) to add a node.'), 'warning');
    }
    return;
  }
  if (ctrl && (key === 'z' || key === 'y')) {
    e.preventDefault();
    if (key === 'y' || e.shiftKey) redo();
    else undo();
  } else if (e.shiftKey && key === 'a') {
    e.preventDefault();
    addMenu.value = { ...mouse.value };
  } else if (ctrl && key === 'd') {
    e.preventDefault();
    duplicate(nodes.value.filter((n) => n.selected).map((n) => n.id));
  } else if (ctrl && key === 'g') {
    e.preventDefault();
    groupSelection(nodes.value.filter((n) => n.selected).map((n) => n.id));
  } else if (key === 'delete' || key === 'backspace') {
    removeEdges(edges.value.filter((e) => e.selected));
    deleteNodes(nodes.value.filter((n) => n.selected).map((n) => n.id));
  }
}
onMounted(() => window.addEventListener('keydown', onKeydown));
// Un fichier lâché hors d'une source ne doit pas faire quitter la page (le navigateur l'ouvrirait).
const swallowFileDrop = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files') && e.preventDefault();
onMounted(() => {
  window.addEventListener('dragover', swallowFileDrop);
  window.addEventListener('drop', swallowFileDrop);
});
onBeforeUnmount(() => {
  window.removeEventListener('dragover', swallowFileDrop);
  window.removeEventListener('drop', swallowFileDrop);
});
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown));

// ── Groupes et suppression ──────────────────────────────────

const groupSelection = (ids) => rebuild((ns) => groupAround(ns, measuredSizes(), ids));

/** Supprime les nœuds non verrouillés parmi `ids` et leurs liens ; supprimer un groupe garde ses nœuds. */
function deleteNodes(ids) {
  const gone = nodes.value.filter((n) => ids.includes(n.id) && !n.data.locked).map((n) => n.id);
  if (!gone.length) return;
  bypassGroupPorts(gone);
  removeEdges(edges.value.filter((e) => gone.includes(e.source) || gone.includes(e.target)));
  rebuild((ns) => removeKeepingChildren(ns, gone));
}

// Une entrée ou une sortie de groupe qui perd son dernier lien (de part et d'autre du cadre) disparaît. Seule la
// perte compte : un schéma qu'on ouvre garde ses entrées et sorties, même pendant que ses liens se chargent.
const portLinks = () => {
  const used = new Set();
  for (const e of edges.value) {
    const from = groupPort(findNode(e.source), e.sourceHandle);
    const to = groupPort(findNode(e.target), e.targetHandle);
    if (from) used.add(`${e.source}#${from.id}`);
    if (to) used.add(`${e.target}#${to.id}`);
  }
  return used;
};
let linkedPorts = new Set();
watch(
  // Extrémités comprises : un lien déplacé d'un socket à l'autre garde son id.
  () => edges.value.map((e) => `${e.source}:${e.sourceHandle}>${e.target}:${e.targetHandle}`).join('|'),
  () => {
    const now = portLinks();
    const lost = [...linkedPorts].filter((k) => !now.has(k));
    linkedPorts = now;
    for (const k of lost) {
      const [groupId, portId] = k.split('#');
      const g = findNode(groupId);
      if (!g) continue;
      const all = portsOf(g);
      updateNodeData(groupId, { ports: { in: all.in.filter((p) => p.id !== portId), out: all.out.filter((p) => p.id !== portId) } });
    }
  },
);

/** Avant de défaire des groupes : ce qui passait par leurs entrées et sorties est relié directement. */
function bypassGroupPorts(ids) {
  const groups = ids.filter((id) => isGroup(findNode(id)));
  if (!groups.length) return;
  const { remove, add } = bypassPorts(nodes.value, edges.value, groups);
  removeEdges(remove.map((e) => e.id));
  addEdges(add.map((e) => ({ ...e, id: uid('e'), type: 'typed' })));
}

const ungroup = (groups) => {
  bypassGroupPorts(groups);
  rebuild((ns) => removeKeepingChildren(ns, groups));
};

// Glisser-déposer dans un groupe : c'est le pointeur qui désigne le groupe visé.
function pointerGroup(event, dragged) {
  if (dragged.every(isGroup)) return null;
  const p = 'changedTouches' in event ? event.changedTouches[0] : event;
  const rect = vueFlowRef.value.getBoundingClientRect();
  return groupAt(plainNodes(), measuredSizes(), project({ x: p.clientX - rect.left, y: p.clientY - rect.top }))?.id ?? null;
}

const movedIds = (dragged, groupId) => dragged.filter((n) => !isGroup(n) && (n.parentNode ?? null) !== groupId).map((n) => n.id);

function onNodeDrag({ event, nodes: dragged }) {
  const g = pointerGroup(event, dragged);
  dropGroup.value = movedIds(dragged, g).length ? g : null;
  showInsertion(insertionAt(event, dragged));
}

function onNodeDragStop({ event, nodes: dragged }) {
  dragging.value = false;
  const g = pointerGroup(event, dragged);
  dropGroup.value = null;
  const ids = movedIds(dragged, g);
  if (ids.length) rebuild((ns) => reparent(ns, ids, g));
  const insertion = insertionAt(event, dragged);
  showInsertion(null);
  if (insertion) insertOnEdge(insertion);
}

// ── Insertion sur un lien ───────────────────────────────────
// Comme dans Blender : un nœud de transformation encore libre (sans aucun lien), lâché sur un lien, s'y intercale.

const INSERT_DISTANCE = 14; // px à l'écran entre le pointeur et le lien

/** Lien sous le pointeur où le nœud glissé peut s'intercaler : `{ edge, input, output, node }` ou `null`. */
function insertionAt(event, dragged) {
  if (dragged.length !== 1) return null;
  const node = findNode(dragged[0].id);
  const def = node?.type === 'transform' && TRANSFORMS[node.data.kind];
  if (!def || edges.value.some((e) => e.source === node.id || e.target === node.id)) return null;
  const p = 'changedTouches' in event ? event.changedTouches[0] : event;
  let best = null;
  for (const edge of edges.value) {
    const d = edgeDistance(edge.id, p.clientX, p.clientY);
    if (d > INSERT_DISTANCE || (best && d >= best.d)) continue;
    const sockets = insertSockets(def, node, edge);
    if (sockets) best = { d, edge, ...sockets, node: node.id };
  }
  return best;
}

/** Entrée et sortie par lesquelles un nœud (type `def`) s'intercale sur `edge` : `{ input, output }` ou `null`. */
function insertSockets(def, node, edge) {
  const from = getSocket(findNode(edge.source), edge.sourceHandle, 'source')?.type;
  const to = getSocket(findNode(edge.target), edge.targetHandle, 'target')?.type;
  const input = bestSocket(inputsOf(def, node), (s) => typeMismatch(from, s.type));
  const output = bestSocket(def.outputs, (s) => typeMismatch(s.type, to));
  return input && output ? { input: input.id, output: output.id } : null;
}

/** Socket de même type de préférence, sinon convertible ; jamais incompatible. */
const bestSocket = (sockets, mismatch) => sockets.find((s) => mismatch(s) === null) ?? sockets.find((s) => mismatch(s) === 'conversion');

// Bouton « + » d'un lien : le menu d'ajout ne propose que les nœuds qui peuvent s'y intercaler.
provide(EDGE_INSERT_KEY, (edgeId, screen) => {
  const edge = edges.value.find((e) => e.id === edgeId);
  if (!edge || schemaLocked.value) return;
  const only = Object.entries(TRANSFORMS)
    .filter(([kind, def]) => insertSockets(def, { data: { kind, values: {} } }, edge))
    .map(([kind]) => kind);
  nodeMenu.value = null;
  addMenu.value = { ...screen, insert: edgeId, only };
});

/** Crée un nœud `kind` centré sur `screen` et l'intercale sur le lien `edgeId`. */
function addOnEdge(kind, screen, edgeId) {
  const edge = edges.value.find((e) => e.id === edgeId);
  const def = TRANSFORMS[kind];
  if (!edge || !def) return;
  const id = uid('n');
  const p = toFlow(screen);
  const node = { id, type: 'transform', position: { x: p.x - 100, y: p.y - 40 }, data: { kind, params: initialParams(TRANSFORMS[kind]), values: {} } };
  const sockets = insertSockets(def, node, edge);
  if (!sockets) return;
  for (const n of nodes.value) n.selected = false;
  addNodes([{ ...node, selected: true }]);
  insertOnEdge({ edge, ...sockets, node: id });
}

/** Distance à l'écran entre un point et le tracé d'un lien (échantillonné). */
function edgeDistance(id, x, y) {
  const path = vueFlowRef.value?.querySelector(`.vue-flow__edge[data-id="${CSS.escape(id)}"] path.vue-flow__edge-path`);
  const m = path?.getScreenCTM();
  if (!m) return Infinity;
  const box = path.getBoundingClientRect();
  const far = INSERT_DISTANCE;
  if (x < box.left - far || x > box.right + far || y < box.top - far || y > box.bottom + far) return Infinity;
  const len = path.getTotalLength();
  let d = Infinity;
  for (let i = 0; i <= 60; i++) {
    const q = path.getPointAtLength((len * i) / 60).matrixTransform(m);
    d = Math.min(d, Math.hypot(q.x - x, q.y - y));
  }
  return d;
}

/** Met en évidence le lien qui recevra le nœud. */
function showInsertion(insertion) {
  for (const e of edges.value) {
    const on = e.id === insertion?.edge.id;
    if (!!e.class !== on) e.class = on ? 'insert-target' : undefined;
  }
}

function insertOnEdge({ edge, input, output, node }) {
  removeEdges([edge.id]);
  addEdges([
    { id: uid('e'), type: 'typed', source: edge.source, sourceHandle: edge.sourceHandle, target: node, targetHandle: input },
    { id: uid('e'), type: 'typed', source: node, sourceHandle: output, target: edge.target, targetHandle: edge.targetHandle },
  ]);
}

// Un groupe déplié s'ajuste à ses nœuds (position, taille, repli…). Pas pendant un glisser :
// le cadre suivrait le nœud, qu'on ne pourrait plus sortir du groupe.
const dragging = ref(false);
watch(
  () =>
    dragging.value ||
    nodes.value
      .map((n) => `${n.id}:${n.parentNode ?? ''}:${!!n.data.collapsed}:${n.data.ports?.in?.length ?? ''}/${n.data.ports?.out?.length ?? ''}:${Math.round(n.position.x)},${Math.round(n.position.y)}:${n.dimensions.width}x${n.dimensions.height}`)
      .join('|'),
  () => {
    if (dragging.value) return;
    const sizes = measuredSizes();
    for (const g of nodes.value) {
      if (!isGroup(g) || g.data.collapsed) continue;
      const children = nodes.value.filter((n) => n.parentNode === g.id);
      const fit = fitGroup(g, children, sizes);
      if (!fit) continue;
      for (const n of children) updateNode(n.id, { position: { x: n.position.x - fit.dx, y: n.position.y - fit.dy } });
      updateNode(g.id, {
        position: { x: g.position.x + fit.dx, y: g.position.y + fit.dy },
        style: { ...g.style, width: `${fit.width}px`, height: `${fit.height}px` },
      });
    }
  },
);

// ── Réorganisation ──────────────────────────────────────────

/** Hauteur de chaque socket dans son nœud, mesurée par Vue Flow (milieu du socket). */
const socketHeights = () =>
  new Map(
    nodes.value.map((n) => {
      const side = (list) => new Map((list ?? []).map((h) => [h.id, h.y + h.height / 2]));
      return [n.id, { source: side(n.handleBounds?.source), target: side(n.handleBounds?.target) }];
    }),
  );

/** Range les nœuds en colonnes dans le sens des liens (les nœuds verrouillés restent en place) ; annulable. */
function arrangeSchema() {
  if (schemaLocked.value || !nodes.value.length) return;
  const before = new Map(nodes.value.map((n) => [n.id, { ...n.position }]));
  const positions = autoLayout(plainNodes(), edges.value, measuredSizes(), socketHeights());
  rebuild((ns) => ns.map((n) => (positions.has(n.id) ? { ...n, position: positions.get(n.id) } : n)));
  nextTick(() => fitView({ padding: 0.15, duration: 300 }));
  const locked = nodes.value.filter((n) => n.data.locked).length;
  const kept = locked
    ? t(
        ` (${locked} nœud${locked > 1 ? 's' : ''} verrouillé${locked > 1 ? 's' : ''} laissé${locked > 1 ? 's' : ''} en place)`,
        ` (${count(locked, 'nœud verrouillé', 'locked node', 'nœuds verrouillés')} left in place)`,
      )
    : '';
  notify(`${t('Schéma réorganisé', 'Schema rearranged')}${kept}.`, 'success', {
    label: t('Annuler', 'Undo'),
    run: () => {
      rebuild((ns) => ns.map((n) => (before.has(n.id) ? { ...n, position: before.get(n.id) } : n)));
      nextTick(() => fitView({ padding: 0.15, duration: 300 }));
    },
  });
}

// ── Duplication ─────────────────────────────────────────────

const toFlow = (p) => {
  const rect = vueFlowRef.value.getBoundingClientRect();
  return project({ x: p.x - rect.left, y: p.y - rect.top });
};

/**
 * Duplique les nœuds `ids` (un groupe avec ses nœuds) et les liens qui les relient entre eux. Les copies
 * suivent la souris jusqu'au clic gauche qui les dépose (dans le groupe sous le pointeur, s'il y en a un) ;
 * Échap ou clic droit annule.
 */
function duplicate(ids) {
  if (schemaLocked.value || placing.value || !ids.length) return;
  const all = plainNodes();
  const byId = new Map(all.map((n) => [n.id, n]));
  const chosen = new Set(ids);
  for (const n of all) if (n.parentNode && chosen.has(n.parentNode)) chosen.add(n.id);
  const originals = all.filter((n) => chosen.has(n.id));
  const newId = new Map(originals.map((n) => [n.id, uid(isGroup(n) ? 'g' : hasTree(n) ? n.type : 'n')]));
  const inCopiedGroup = (n) => n.parentNode && chosen.has(n.parentNode);
  const abs = (n) => (n.parentNode ? { x: byId.get(n.parentNode).position.x + n.position.x, y: byId.get(n.parentNode).position.y + n.position.y } : n.position);
  const tops = originals.filter((n) => !inCopiedGroup(n));
  const left = Math.min(...tops.map((n) => abs(n).x));
  const top = Math.min(...tops.map((n) => abs(n).y));
  const at = toFlow(mouse.value);

  const copies = originals.map(({ parentNode, selected: _, ...n }) => {
    const data = JSON.parse(JSON.stringify(n.data));
    delete data.locked;
    if ('label' in data) data.label = `${data.label} (${t('copie', 'copy')})`;
    const copy = { ...n, id: newId.get(n.id), data, selected: false };
    if (inCopiedGroup({ parentNode })) return { ...copy, parentNode: newId.get(parentNode), position: { ...n.position } };
    const p = abs({ ...n, parentNode });
    return { ...copy, position: { x: at.x + p.x - left, y: at.y + p.y - top } };
  });
  const links = edges.value
    .filter((e) => chosen.has(e.source) && chosen.has(e.target))
    .map((e) => ({ id: uid('e'), type: 'typed', source: newId.get(e.source), sourceHandle: e.sourceHandle, target: newId.get(e.target), targetHandle: e.targetHandle }));

  for (const n of nodes.value) n.selected = false;
  addNodes(groupsFirst(copies));
  addEdges(links);
  placing.value = {
    ids: copies.map((c) => c.id),
    tops: copies.filter((c) => !c.parentNode).map((c) => ({ id: c.id, dx: c.position.x - at.x, dy: c.position.y - at.y, group: isGroup(c) })),
  };
  window.addEventListener('pointermove', onPlacingMove);
  window.addEventListener('pointerdown', onPlacingDown, true);
}

/** Groupe sous le pointeur où déposer les copies (aucun si elles contiennent un groupe : pas d'imbrication). */
function placingGroup(p) {
  if (placing.value.tops.some((t) => t.group)) return null;
  const others = plainNodes().filter((n) => !placing.value.ids.includes(n.id));
  return groupAt(others, measuredSizes(), toFlow(p))?.id ?? null;
}

function onPlacingMove(e) {
  const at = toFlow({ x: e.clientX, y: e.clientY });
  for (const t of placing.value.tops) updateNode(t.id, { position: { x: at.x + t.dx, y: at.y + t.dy } });
  dropGroup.value = placingGroup({ x: e.clientX, y: e.clientY });
}

function onPlacingDown(e) {
  // Le clic sert à déposer : Vue Flow ne doit pas le recevoir (désélection, déplacement du fond…).
  e.preventDefault();
  e.stopPropagation();
  window.addEventListener('click', (c) => c.stopPropagation(), { capture: true, once: true });
  window.addEventListener('contextmenu', (c) => c.preventDefault(), { capture: true, once: true });
  if (e.button === 0) onPlacingMove(e);
  endPlacing(e.button === 0);
}

function endPlacing(keep) {
  window.removeEventListener('pointermove', onPlacingMove);
  window.removeEventListener('pointerdown', onPlacingDown, true);
  const { ids, tops } = placing.value;
  const g = dropGroup.value;
  placing.value = null;
  dropGroup.value = null;
  if (!keep) {
    removeEdges(edges.value.filter((e) => ids.includes(e.source) || ids.includes(e.target)));
    removeNodes(ids);
    return;
  }
  if (g) rebuild((ns) => reparent(ns, tops.map((t) => t.id), g));
  nextTick(() => {
    for (const n of nodes.value) n.selected = ids.includes(n.id);
  });
}
onBeforeUnmount(() => placing.value && endPlacing(false));

// ── Repli et menu contextuel des nœuds ──────────────────────

function patchNodes(list, patch) {
  for (const n of list) updateNodeData(n.id, patch(n));
  nextTick(() => updateNodeInternals(list.map((n) => n.id)));
}

const hasTree = (n) => n.type === 'source' || n.type === 'target';

/** Replie (ou déplie) les nœuds et, dans les sources et cibles, toute l'arborescence des champs. */
const collapseAll = (collapsed) =>
  patchNodes(nodes.value, (n) => (hasTree(n) ? { collapsed, fields: setTreeCollapsed(n.data.fields, collapsed) } : { collapsed }));

/** Clic droit sur un nœud : le menu agit sur toute la sélection si le nœud en fait partie. */
const nodeMenu = ref(null);

onNodeContextMenu(({ event, node }) => {
  event.preventDefault();
  addMenu.value = null;
  const ids = node.selected ? nodes.value.filter((n) => n.selected).map((n) => n.id) : [node.id];
  if (!node.selected) for (const n of nodes.value) n.selected = n.id === node.id;
  nodeMenu.value = { x: event.clientX, y: event.clientY, ids };
});

const nodeMenuEntries = computed(() => {
  if (!nodeMenu.value) return [];
  const { ids } = nodeMenu.value;
  const targets = nodes.value.filter((n) => ids.includes(n.id));
  const allCollapsed = targets.every((n) => n.data.collapsed);
  const trees = targets.filter(hasTree);
  const tree = (collapsed) => patchNodes(trees, (n) => ({ collapsed: false, fields: setTreeCollapsed(n.data.fields, collapsed) }));
  const allLocked = targets.every((n) => n.data.locked);
  const unlocked = targets.filter((n) => !n.data.locked).map((n) => n.id);
  const ro = schemaLocked.value;
  const groupable = targets.filter((n) => !isGroup(n)).map((n) => n.id);
  const grouped = targets.filter((n) => n.parentNode).map((n) => n.id);
  const groups = targets.filter(isGroup).map((n) => n.id);
  // Renvoi : d'un seul bloc de calcul ou d'un groupe (pas d'une source, d'une cible ni d'un autre renvoi).
  const aliasable = targets.length === 1 && (targets[0].type === 'transform' || isGroup(targets[0])) ? targets[0] : null;
  return [
    { label: allCollapsed ? t('Déplier', 'Expand') : t('Replier', 'Collapse'), action: () => patchNodes(targets, () => ({ collapsed: !allCollapsed })) },
    ...(trees.length
      ? [
          { label: t('Déplier toute l’arborescence', 'Expand the whole tree'), action: () => tree(false) },
          { label: t('Replier toute l’arborescence', 'Collapse the whole tree'), action: () => tree(true) },
        ]
      : []),
    ...(groupable.length
      ? [
          {
            label: groupable.length > 1 ? t('Grouper la sélection', 'Group the selection') : t('Créer un groupe autour', 'Create a group around'),
            hint: 'Ctrl G',
            disabled: ro,
            action: () => groupSelection(groupable),
          },
        ]
      : []),
    ...(grouped.length ? [{ label: t('Sortir du groupe', 'Remove from the group'), disabled: ro, action: () => rebuild((ns) => reparent(ns, grouped, null)) }] : []),
    ...(groups.length
      ? [{ label: t('Dégrouper (garder les nœuds)', 'Ungroup (keep the nodes)'), disabled: ro, action: () => ungroup(groups) }]
      : []),
    { label: t('Dupliquer', 'Duplicate'), hint: 'Ctrl D', disabled: ro, action: () => duplicate(ids) },
    ...(aliasable ? [{ label: t('Créer un renvoi', 'Create an alias'), disabled: ro, action: () => createAlias(aliasable.id) }] : []),
    { label: allLocked ? t('Déverrouiller', 'Unlock') : t('Verrouiller', 'Lock'), disabled: ro, action: () => patchNodes(targets, () => ({ locked: !allLocked })) },
    {
      label:
        unlocked.length && unlocked.length < ids.length
          ? t(`Supprimer (${unlocked.length} non verrouillé${unlocked.length > 1 ? 's' : ''})`, `Delete (${unlocked.length} unlocked)`)
          : t('Supprimer', 'Delete'),
      hint: t('Suppr', 'Del'),
      danger: true,
      disabled: ro || !unlocked.length,
      action: () => deleteNodes(unlocked),
    },
  ];
});
</script>
