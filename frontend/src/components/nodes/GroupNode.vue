<template>
  <div class="group-node" :class="{ selected, collapsed: data.collapsed, colored: !!data.color }" :style="data.color && { '--group-color': data.color }">
    <div class="group-header">
      <CollapseButton :node-id="id" :collapsed="data.collapsed" />
      <input class="node-title nodrag" :disabled="readOnly" :value="data.label" :title="data.label" :size="data.collapsed ? Math.max((data.label ?? '').length, 4) : undefined" @input="updateNodeData(id, { label: $event.target.value })" />
      <v-menu location="bottom" :disabled="readOnly">
        <template #activator="{ props: menu }">
          <button v-bind="menu" class="color-swatch nodrag" :disabled="readOnly" :title="t('Couleur du groupe', 'Group color')" />
        </template>
        <v-card class="pa-2" width="196">
          <div class="color-palette">
            <button
              v-for="c in GROUP_COLORS"
              :key="c.value"
              class="color-choice"
              :class="{ on: (data.color ?? null) === c.value }"
              :style="{ background: c.value ?? DEFAULT_GROUP_COLOR }"
              :title="c.label"
              @click="updateNodeData(id, { color: c.value })"
            />
          </div>
          <label class="color-custom">
            {{ t('Autre couleur', 'Other color') }}
            <input type="color" :value="data.color ?? DEFAULT_GROUP_COLOR" @input="updateNodeData(id, { color: $event.target.value })" />
          </label>
        </v-card>
      </v-menu>
      <span class="group-count">{{ countOf(count, 'nœud', 'node') }}</span>
      <LockButton :node-id="id" :locked="data.locked" />
    </div>
    <!-- Entrées (bord gauche) et sorties (bord droit) : un rond sur le cadre, moitié extérieure et moitié intérieure. -->
    <template v-if="!data.collapsed">
      <div
        v-for="(p, i) in ports.in"
        :key="p.id"
        class="group-port in nodrag"
        :style="{ top: `${PORT_TOP + i * PORT_PITCH}px`, '--port-color': p.color }"
        :title="p.title"
      >
        <Handle :id="portHandle.inOuter(p.id)" type="target" :position="Position.Left" class="port-half" />
        <Handle :id="portHandle.inInner(p.id)" type="source" :position="Position.Right" class="port-half" />
      </div>
      <div
        v-for="(p, i) in ports.out"
        :key="p.id"
        class="group-port out nodrag"
        :style="{ top: `${PORT_TOP + i * PORT_PITCH}px`, '--port-color': p.color }"
        :title="p.title"
      >
        <Handle :id="portHandle.outInner(p.id)" type="target" :position="Position.Left" class="port-half" />
        <Handle :id="portHandle.outOuter(p.id)" type="source" :position="Position.Right" class="port-half" />
      </div>
    </template>
    <!-- Replié : les liens extérieurs aboutissent à l'en-tête ; ceux de l'intérieur sont masqués (voir TypedEdge). -->
    <template v-else>
      <template v-for="p in ports.in" :key="p.id">
        <Handle :id="portHandle.inOuter(p.id)" type="target" :position="Position.Left" :connectable="false" class="socket hidden-socket" />
        <Handle :id="portHandle.inInner(p.id)" type="source" :position="Position.Right" :connectable="false" class="socket hidden-socket" />
      </template>
      <template v-for="p in ports.out" :key="p.id">
        <Handle :id="portHandle.outInner(p.id)" type="target" :position="Position.Left" :connectable="false" class="socket hidden-socket" />
        <Handle :id="portHandle.outOuter(p.id)" type="source" :position="Position.Right" :connectable="false" class="socket hidden-socket" />
      </template>
    </template>
    <!-- Fond opaque : il masque ce qui passe dessous et capte la souris (sans déplacer le groupe, saisi par son en-tête). -->
    <div v-if="!data.collapsed" class="group-body nodrag">
      <div v-if="count === 0" class="group-empty">{{ t('Glissez des nœuds ici', 'Drag nodes here') }}</div>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, watch } from 'vue';
import { Handle, Position, useVueFlow } from '@vue-flow/core';
import CollapseButton from './CollapseButton.vue';
import LockButton from './LockButton.vue';
import { outputType } from '../../lib/graph';
import { portHandle, portsOf } from '../../lib/groupPorts';
import { DEFAULT_GROUP_COLOR, GROUP_COLORS, PORT_PITCH, PORT_TOP } from '../../lib/groups';
import { baseOf, SOCKET_COLORS, socketTitle } from '../../lib/types';
import { count as countOf, t } from '../../lib/i18n';
import { useReadOnly } from './shared';

/**
 * Cadre qui regroupe des nœuds ; sa taille s'ajuste à eux (voir MappingEditor). Replié, il se réduit à son en-tête :
 * ses nœuds sont masqués et leurs liens aboutissent à l'en-tête (voir TypedEdge).
 */
defineOptions({ inheritAttrs: false });

const props = defineProps({
  id: { type: String, required: true },
  data: { type: Object, required: true },
  selected: Boolean,
});

const { updateNodeData, updateNodeInternals, nodes, edges, findNode } = useVueFlow();
const readOnly = useReadOnly(() => props.data.locked);
const count = computed(() => nodes.value.filter((n) => n.parentNode === props.id).length);

/** Entrées et sorties (voir lib/groupPorts.js), colorées selon le type de la valeur qui les traverse. */
const ports = computed(() => {
  const incoming = (nodeId, handle) => edges.value.find((e) => e.target === nodeId && e.targetHandle === handle);
  const typed = (list, handleOf, what) =>
    list.map((p) => {
      const type = outputType(findNode, incoming, props.id, handleOf(p.id)) ?? 'any';
      return { ...p, color: SOCKET_COLORS[baseOf(type)], title: `${what} : ${p.label}\n${socketTitle(type)}` };
    });
  const { in: ins, out } = portsOf(props);
  return { in: typed(ins, portHandle.inInner, t('Entrée du groupe', 'Group input')), out: typed(out, portHandle.outOuter, t('Sortie du groupe', 'Group output')) };
});
// Une entrée ou une sortie apparaît, disparaît, ou le groupe se replie : Vue Flow doit re-mesurer les sockets.
watch(
  () => `${!!props.data.collapsed}|${ports.value.in.map((p) => p.id)}|${ports.value.out.map((p) => p.id)}`,
  () => nextTick(() => updateNodeInternals([props.id])),
);
</script>
