<template>
  <div
    class="node node-alias"
    :class="{ selected, collapsed: data.collapsed, locked: readOnly, missing: !outputs, sized: data.width }"
    :style="widthStyle(data)"
  >
    <div class="node-header" :style="{ background: color }">
      <WidthHandle :node-id="id" :read-only="readOnly" />
      <CollapseButton :node-id="id" :collapsed="data.collapsed" />
      <span class="mdi mdi-arrow-right-bottom alias-mark" :title="t('Renvoi : les sorties d’un bloc ou d’un groupe, montrées ici', 'Alias: the outputs of a node or a group, shown here')" />
      <span class="node-title-static" :title="title">{{ title }}</span>
      <button
        v-if="outputs"
        class="icon-btn nodrag mdi mdi-crosshairs-gps"
        :title="t('Aller à l’original (le sélectionner et centrer la vue dessus)', 'Go to the original (select it and center the view on it)')"
        @click="goToOriginal"
      />
      <LockButton :node-id="id" :locked="data.locked" />
      <template v-if="data.collapsed">
        <Handle
          v-for="o in outputs ?? []"
          :id="o.id"
          :key="o.id"
          type="source"
          :position="Position.Right"
          :connectable="false"
          class="socket hidden-socket"
        />
      </template>
    </div>

    <div v-if="!data.collapsed" class="node-body">
      <div v-if="!outputs" class="alias-missing">
        ⛔ {{ t('Original supprimé : ce renvoi ne donne plus rien.', 'Original deleted: this alias gives nothing anymore.') }}
      </div>
      <div v-else-if="!outputs.length" class="alias-missing">
        {{ t('Aucune sortie du groupe n’est encore reliée à l’extérieur.', 'No output of the group is linked outside yet.') }}
      </div>
      <div v-for="o in outputs ?? []" :key="o.id" class="row out-row">
        <span class="out-value" :title="formatValue(o.value)">{{ formatValue(o.value) }}</span>
        <span class="alias-output" :title="o.label">{{ o.label }}</span>
        <Handle :id="o.id" type="source" :position="Position.Right" v-bind="socketAttrs(o.type)" />
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, watch } from 'vue';
import { Handle, Position, useVueFlow } from '@vue-flow/core';
import CollapseButton from './CollapseButton.vue';
import LockButton from './LockButton.vue';
import WidthHandle from './WidthHandle.vue';
import { aliasHandle, aliasOutputs } from '../../lib/aliases';
import { getSocket, outputIds, outputType } from '../../lib/graph';
import { DEFAULT_GROUP_COLOR } from '../../lib/groups';
import { t } from '../../lib/i18n';
import { TRANSFORMS } from '../../lib/transforms';
import { formatValue, HEADER_COLORS } from '../../lib/types';
import { socketAttrs, useReadOnly, useResults, widthStyle } from './shared';

defineOptions({ inheritAttrs: false });

/**
 * Renvoi (voir lib/aliases.js) : montre ici les sorties d'un bloc ou d'un groupe placé ailleurs, avec leurs valeurs,
 * pour relier une cible lointaine sans tirer un long lien. Rien ne s'y modifie : tout se fait dans l'original.
 */
const props = defineProps({
  id: { type: String, required: true },
  data: { type: Object, required: true },
  selected: Boolean,
});

const { findNode, nodes, edges, fitView, updateNodeInternals } = useVueFlow();
const { outputsOf } = useResults();
const readOnly = useReadOnly(() => props.data.locked);

const original = computed(() => findNode(props.data.refId));

/** Nom d'un nœud : son titre, ou celui de son type de bloc. */
const nameOf = (n) => n?.data.label || TRANSFORMS[n?.data.kind]?.label || '';

const title = computed(() => (original.value ? nameOf(original.value) : t('Original supprimé', 'Original deleted')));

const color = computed(() => {
  const n = original.value;
  if (!n) return 'var(--danger)';
  if (n.type === 'group') return n.data.color ?? DEFAULT_GROUP_COLOR;
  return n.type === 'transform' ? HEADER_COLORS[TRANSFORMS[n.data.kind]?.category] : HEADER_COLORS[n.type];
});

/** Sorties montrées (`null` : original disparu), avec leur libellé, leur type réel et leur valeur. */
const outputs = computed(() => {
  const list = aliasOutputs({ data: props.data }, nodes.value, edges.value, outputIds);
  if (!list) return null;
  const incoming = (nodeId, handle) => edges.value.find((e) => e.target === nodeId && e.targetHandle === handle);
  const inGroup = original.value?.type === 'group';
  return list.map(({ nodeId, handle }) => {
    const n = findNode(nodeId);
    const name = getSocket(n, handle, 'source')?.name ?? handle;
    return {
      id: aliasHandle(nodeId, handle),
      // Dans un groupe : le bloc d'où vient la sortie, puis la sortie.
      label: inGroup ? `${nameOf(n)} › ${name}` : name,
      type: outputType(findNode, incoming, nodeId, handle) ?? 'any',
      value: outputsOf(nodeId)[handle],
    };
  });
});
// Une sortie apparaît ou disparaît : Vue Flow doit re-mesurer les sockets.
watch(
  () => outputs.value?.map((o) => o.id).join('|'),
  () => nextTick(() => updateNodeInternals([props.id])),
);

function goToOriginal() {
  for (const n of nodes.value) n.selected = n.id === props.data.refId;
  fitView({ nodes: [props.data.refId], padding: 0.6, duration: 300, maxZoom: 1.2 });
}
</script>
