<script setup lang='ts'>
import { Scope } from '@sekiso/vue'
import { collections, setupFavoriteCollectionAutoCache } from './data'
import { footer } from './sekiso/behavior/footer'
import { useCurrentCollection } from './store'
import { parseQueryList } from './utils/query'
import { formatPageTitle, resolveCollectionTitle } from './utils/title'

const stopFavoriteCache = setupFavoriteCollectionAutoCache()
onUnmounted(stopFavoriteCache)

const route = useRoute()
const currentCollection = useCurrentCollection()
const collectionById = new Map(collections.map(c => [c.id, c]))

const pageTitle = computed(() => {
  const path = route.path.replace(/\/+$/, '') || '/'
  if (path === '/settings')
    return formatPageTitle({ section: 'Settings' })
  if (path === '/bag')
    return formatPageTitle({ section: 'Shared bag' })
  if (path.startsWith('/collection/')) {
    const rawId = route.params.id
    const id = Array.isArray(rawId)
      ? rawId[0]
      : (rawId || '')
    const name = resolveCollectionTitle(id, currentCollection.value, key => collectionById.get(key))
    return formatPageTitle({
      collection: name,
      categories: parseQueryList(route.query.category),
      variants: parseQueryList(route.query.variant),
    })
  }
  return formatPageTitle({})
})

useTitle(pageTitle)

const buildDate = new Date(__BUILD_TIME__)
const time = useDateFormat(buildDate, 'YYYY/MM/DD HH:mm')
const ago = useTimeAgo(buildDate)
const footerOptions = computed(() => ({ time: time.value, ago: ago.value }))
</script>

<template>
  <!-- One footer instance, for every view that embeds `footerView` -->
  <Scope :of="footer" :options="footerOptions">
    <!-- On mobile the document scrolls, so iOS scrolls to the top on a status bar tap -->
    <div class="flex flex-col min-h-screen md:h-screen md:overflow-hidden bg-base">
      <div class="flex-auto md:h-full md:overflow-overlay">
        <RouterView />
      </div>
      <Progress />
      <AnchorTooltip />
    </div>
  </Scope>
</template>
