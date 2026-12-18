(function (global) {
  'use strict'

  const STORAGE_KEY = 'react-tasks-lists'
  const LEGACY_STORAGE_KEY = 'react-tasks'
  const DEFAULT_LIST_NAME = 'Tasks'

  const SAMPLE_TASKS = [
    { id: 'sample-1', text: 'Try the demo', done: true },
    { id: 'sample-2', text: 'Add your own task', done: false },
    { id: 'sample-3', text: 'Check it off', done: false },
  ]

  function createId() {
    return global.crypto.randomUUID()
  }

  function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value)
  }

  function isValidTask(task) {
    return (
      isPlainObject(task) &&
      typeof task.id === 'string' &&
      task.id.length > 0 &&
      typeof task.text === 'string' &&
      typeof task.done === 'boolean'
    )
  }

  function normalizeTasks(tasks) {
    if (!Array.isArray(tasks)) return null
    const normalized = []
    for (const task of tasks) {
      if (!isValidTask(task)) return null
      normalized.push({ id: task.id, text: task.text, done: task.done })
    }
    return normalized
  }

  function isNonBlankString(value) {
    return typeof value === 'string' && value.trim().length > 0
  }

  function isValidList(list) {
    return (
      isPlainObject(list) &&
      isNonBlankString(list.id) &&
      isNonBlankString(list.name) &&
      Array.isArray(list.tasks) &&
      list.tasks.every(isValidTask)
    )
  }

  function normalizeLists(lists) {
    if (!Array.isArray(lists) || lists.length === 0) return null
    const normalized = []
    const seenIds = new Set()
    for (const list of lists) {
      if (!isValidList(list) || seenIds.has(list.id)) return null
      seenIds.add(list.id)
      normalized.push({
        id: list.id,
        name: list.name,
        tasks: list.tasks.map((task) => ({
          id: task.id,
          text: task.text,
          done: task.done,
        })),
      })
    }
    return normalized
  }

  function normalizeState(value) {
    if (!isPlainObject(value)) return null
    const lists = normalizeLists(value.lists)
    if (!lists) return null
    const hasMatchingActiveList = lists.some(
      (list) => list.id === value.activeListId,
    )
    return {
      lists,
      activeListId: hasMatchingActiveList ? value.activeListId : lists[0].id,
    }
  }

  function createDefaultState() {
    const id = createId()
    return {
      lists: [
        {
          id,
          name: DEFAULT_LIST_NAME,
          tasks: SAMPLE_TASKS.map((task) => ({ ...task })),
        },
      ],
      activeListId: id,
    }
  }

  function loadState(storage) {
    if (!storage) {
      return { state: createDefaultState(), migratedFromLegacy: false }
    }

    try {
      const storedRaw = storage.getItem(STORAGE_KEY)
      if (typeof storedRaw === 'string') {
        try {
          const normalized = normalizeState(JSON.parse(storedRaw))
          if (normalized) {
            return { state: normalized, migratedFromLegacy: false }
          }
        } catch {
          // Invalid JSON falls through to legacy migration/default state.
        }
      }

      const legacyRaw = storage.getItem(LEGACY_STORAGE_KEY)
      if (typeof legacyRaw === 'string') {
        try {
          const legacyTasks = normalizeTasks(JSON.parse(legacyRaw))
          if (legacyTasks) {
            const id = createId()
            return {
              state: {
                lists: [{ id, name: DEFAULT_LIST_NAME, tasks: legacyTasks }],
                activeListId: id,
              },
              migratedFromLegacy: true,
            }
          }
        } catch {
          // Invalid legacy JSON falls through to the default state.
        }
      }
    } catch {
      // Unavailable storage should not prevent the app from working in memory.
    }

    return { state: createDefaultState(), migratedFromLegacy: false }
  }

  function saveState(storage, state, options = {}) {
    if (!storage) return false
    const removeLegacy = Boolean(options.removeLegacy)

    try {
      storage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          lists: state.lists,
          activeListId: state.activeListId,
        }),
      )
    } catch {
      return false
    }

    if (removeLegacy) {
      try {
        storage.removeItem(LEGACY_STORAGE_KEY)
      } catch {
        // The migrated state is saved; failing cleanup must not crash the app.
      }
    }

    return true
  }

  function getActiveList(state) {
    return (
      state.lists.find((list) => list.id === state.activeListId) ||
      state.lists[0]
    )
  }

  function updateActiveTasks(state, update) {
    const active = getActiveList(state)
    const lists = state.lists.map((list) =>
      list.id === active.id ? { ...list, tasks: update(list.tasks) } : list,
    )
    return { lists, activeListId: active.id }
  }

  function addList(state, name, id) {
    const trimmed = name.trim()
    if (!trimmed) return state
    const listId = id ?? createId()
    return {
      lists: [...state.lists, { id: listId, name: trimmed, tasks: [] }],
      activeListId: listId,
    }
  }

  function renameList(state, listId, name) {
    const trimmed = name.trim()
    if (!trimmed) return state
    let found = false
    const lists = state.lists.map((list) => {
      if (list.id !== listId) return list
      found = true
      return { ...list, name: trimmed }
    })
    if (!found) return state
    return { lists, activeListId: state.activeListId }
  }

  function deleteList(state, listId) {
    if (state.lists.length <= 1) return state
    const active = getActiveList(state)
    const remaining = state.lists.filter((list) => list.id !== listId)
    if (remaining.length === state.lists.length) return state

    const nextActiveId =
      active.id === listId
        ? remaining[0].id
        : remaining.some((list) => list.id === state.activeListId)
          ? state.activeListId
          : remaining[0].id

    return { lists: remaining, activeListId: nextActiveId }
  }

  function switchList(state, listId) {
    if (!state.lists.some((list) => list.id === listId)) return state
    if (state.activeListId === listId) return state
    return { lists: state.lists, activeListId: listId }
  }

  function addTask(state, text, id) {
    const trimmed = text.trim()
    if (!trimmed) return state
    const task = { id: id ?? createId(), text: trimmed, done: false }
    return updateActiveTasks(state, (tasks) => [task, ...tasks])
  }

  function toggleTask(state, taskId) {
    return updateActiveTasks(state, (tasks) =>
      tasks.map((task) =>
        task.id === taskId ? { ...task, done: !task.done } : task,
      ),
    )
  }

  function removeTask(state, taskId) {
    return updateActiveTasks(state, (tasks) =>
      tasks.filter((task) => task.id !== taskId),
    )
  }

  function clearCompleted(state) {
    return updateActiveTasks(state, (tasks) =>
      tasks.filter((task) => !task.done),
    )
  }

  global.TaskStore = {
    STORAGE_KEY,
    LEGACY_STORAGE_KEY,
    DEFAULT_LIST_NAME,
    SAMPLE_TASKS,
    createId,
    isNonBlankString,
    isValidTask,
    isValidList,
    normalizeTasks,
    normalizeLists,
    normalizeState,
    createDefaultState,
    loadState,
    saveState,
    getActiveList,
    addList,
    renameList,
    deleteList,
    switchList,
    addTask,
    toggleTask,
    removeTask,
    clearCompleted,
  }
})(typeof globalThis !== 'undefined' ? globalThis : this)
