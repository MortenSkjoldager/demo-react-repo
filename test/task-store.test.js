import test from 'node:test'
import assert from 'node:assert/strict'
import '../src/task-store.js'

const store = globalThis.TaskStore

class MemoryStorage {
  constructor(initial = {}) {
    this.data = new Map(Object.entries(initial))
  }

  getItem(key) {
    return this.data.has(key) ? this.data.get(key) : null
  }

  setItem(key, value) {
    this.data.set(key, String(value))
  }

  removeItem(key) {
    this.data.delete(key)
  }
}

function makeState() {
  return {
    lists: [
      {
        id: 'work',
        name: 'Work',
        tasks: [
          { id: 'work-1', text: 'Write report', done: false },
          { id: 'work-2', text: 'Send email', done: true },
        ],
      },
      {
        id: 'home',
        name: 'Home',
        tasks: [{ id: 'home-1', text: 'Buy milk', done: false }],
      },
    ],
    activeListId: 'work',
  }
}

test('fresh storage creates default Tasks list with sample tasks', () => {
  const loaded = store.loadState(new MemoryStorage())

  assert.equal(loaded.migratedFromLegacy, false)
  assert.equal(loaded.state.lists.length, 1)
  assert.equal(loaded.state.lists[0].name, 'Tasks')
  assert.equal(loaded.state.activeListId, loaded.state.lists[0].id)
  assert.deepEqual(loaded.state.lists[0].tasks, store.SAMPLE_TASKS)
  assert.notEqual(loaded.state.lists[0].tasks, store.SAMPLE_TASKS)
})

test('valid stored lists load and preserve data', () => {
  const state = makeState()
  const storage = new MemoryStorage({
    [store.STORAGE_KEY]: JSON.stringify(state),
  })

  const loaded = store.loadState(storage)

  assert.equal(loaded.migratedFromLegacy, false)
  assert.deepEqual(loaded.state, state)
})

test('valid lists with missing or mismatched activeListId select first list', () => {
  const state = makeState()

  const missing = store.loadState(
    new MemoryStorage({
      [store.STORAGE_KEY]: JSON.stringify({ lists: state.lists }),
    }),
  )
  assert.equal(missing.state.activeListId, 'work')

  const mismatched = store.loadState(
    new MemoryStorage({
      [store.STORAGE_KEY]: JSON.stringify({
        lists: state.lists,
        activeListId: 'missing',
      }),
    }),
  )
  assert.equal(mismatched.state.activeListId, 'work')
})

test('legacy tasks migrate into a default Tasks list preserving order and fields', () => {
  const legacyTasks = [
    { id: 'legacy-2', text: 'Second', done: true },
    { id: 'legacy-1', text: 'First', done: false },
  ]
  const storage = new MemoryStorage({
    [store.LEGACY_STORAGE_KEY]: JSON.stringify(legacyTasks),
  })

  const loaded = store.loadState(storage)

  assert.equal(loaded.migratedFromLegacy, true)
  assert.equal(loaded.state.lists.length, 1)
  assert.equal(loaded.state.lists[0].name, 'Tasks')
  assert.equal(loaded.state.activeListId, loaded.state.lists[0].id)
  assert.deepEqual(loaded.state.lists[0].tasks, legacyTasks)
})

test('empty legacy task array is valid and does not reseed samples', () => {
  const storage = new MemoryStorage({
    [store.LEGACY_STORAGE_KEY]: '[]',
  })

  const loaded = store.loadState(storage)

  assert.equal(loaded.migratedFromLegacy, true)
  assert.deepEqual(loaded.state.lists[0].tasks, [])
})

test('malformed new state falls back to valid legacy data', () => {
  const legacyTasks = [{ id: 'legacy-1', text: 'Keep me', done: false }]
  const storage = new MemoryStorage({
    [store.STORAGE_KEY]: JSON.stringify({
      lists: [{ id: 'bad', name: '', tasks: [] }],
      activeListId: 'bad',
    }),
    [store.LEGACY_STORAGE_KEY]: JSON.stringify(legacyTasks),
  })

  const loaded = store.loadState(storage)

  assert.equal(loaded.migratedFromLegacy, true)
  assert.deepEqual(loaded.state.lists[0].tasks, legacyTasks)
})

test('malformed or invalid stored data falls back to default sample tasks', () => {
  const malformedValues = [
    '{not json',
    JSON.stringify({ lists: [] }),
    JSON.stringify({
      lists: [{ id: 'a', name: 'A', tasks: [{ id: 't', text: 5, done: false }] }],
    }),
    JSON.stringify({
      lists: [{ id: 'a', name: 'A', tasks: [{ id: '', text: 'x', done: false }] }],
    }),
    JSON.stringify({
      lists: [{ id: 'a', name: '   ', tasks: [] }],
    }),
  ]

  for (const value of malformedValues) {
    const loaded = store.loadState(
      new MemoryStorage({ [store.STORAGE_KEY]: value }),
    )
    assert.equal(loaded.migratedFromLegacy, false)
    assert.equal(loaded.state.lists.length, 1)
    assert.equal(loaded.state.lists[0].name, 'Tasks')
    assert.deepEqual(loaded.state.lists[0].tasks, store.SAMPLE_TASKS)
  }
})

test('stored lists with non-string, empty, or whitespace-only ids are rejected', () => {
  const invalidIds = [null, 42, '', '   ', '\t\n']
  for (const id of invalidIds) {
    const loaded = store.loadState(
      new MemoryStorage({
        [store.STORAGE_KEY]: JSON.stringify({
          lists: [{ id, name: 'A', tasks: [] }],
          activeListId: 'a',
        }),
      }),
    )
    assert.equal(loaded.migratedFromLegacy, false)
    assert.equal(loaded.state.lists.length, 1)
    assert.equal(loaded.state.lists[0].name, 'Tasks')
    assert.deepEqual(loaded.state.lists[0].tasks, store.SAMPLE_TASKS)
  }
})

test('stored lists with duplicate ids are rejected as a whole', () => {
  const loaded = store.loadState(
    new MemoryStorage({
      [store.STORAGE_KEY]: JSON.stringify({
        lists: [
          { id: 'dup', name: 'First', tasks: [] },
          { id: 'dup', name: 'Second', tasks: [] },
        ],
        activeListId: 'dup',
      }),
    }),
  )

  assert.equal(loaded.migratedFromLegacy, false)
  assert.equal(loaded.state.lists.length, 1)
  assert.equal(loaded.state.lists[0].name, 'Tasks')
  assert.deepEqual(loaded.state.lists[0].tasks, store.SAMPLE_TASKS)
})

test('stored lists with non-string, empty, or whitespace-only names are rejected', () => {
  const invalidNames = [null, 42, '', '   ', '\t\n']
  for (const name of invalidNames) {
    const loaded = store.loadState(
      new MemoryStorage({
        [store.STORAGE_KEY]: JSON.stringify({
          lists: [{ id: 'a', name, tasks: [] }],
          activeListId: 'a',
        }),
      }),
    )
    assert.equal(loaded.migratedFromLegacy, false)
    assert.equal(loaded.state.lists.length, 1)
    assert.equal(loaded.state.lists[0].name, 'Tasks')
    assert.deepEqual(loaded.state.lists[0].tasks, store.SAMPLE_TASKS)
  }
})

test('unique non-blank ids and names load even with duplicate names and surrounding name whitespace', () => {
  const storedState = {
    lists: [
      { id: 'one', name: 'Same', tasks: [] },
      { id: 'two', name: '  Same  ', tasks: [] },
    ],
    activeListId: 'two',
  }
  const loaded = store.loadState(
    new MemoryStorage({
      [store.STORAGE_KEY]: JSON.stringify(storedState),
    }),
  )

  assert.equal(loaded.migratedFromLegacy, false)
  assert.deepEqual(loaded.state, storedState)
})

test('invalid list ids fall back to valid legacy data including an empty array', () => {
  const invalidStoredState = {
    lists: [
      { id: 'dup', name: 'First', tasks: [] },
      { id: 'dup', name: 'Second', tasks: [] },
    ],
    activeListId: 'dup',
  }

  const legacyTasks = [{ id: 'legacy-1', text: 'Keep me', done: true }]
  const withLegacy = store.loadState(
    new MemoryStorage({
      [store.STORAGE_KEY]: JSON.stringify(invalidStoredState),
      [store.LEGACY_STORAGE_KEY]: JSON.stringify(legacyTasks),
    }),
  )
  assert.equal(withLegacy.migratedFromLegacy, true)
  assert.equal(withLegacy.state.lists.length, 1)
  assert.equal(withLegacy.state.lists[0].name, 'Tasks')
  assert.deepEqual(withLegacy.state.lists[0].tasks, legacyTasks)

  const withEmptyLegacy = store.loadState(
    new MemoryStorage({
      [store.STORAGE_KEY]: JSON.stringify({
        lists: [{ id: '   ', name: 'Blank id', tasks: [] }],
        activeListId: '   ',
      }),
      [store.LEGACY_STORAGE_KEY]: '[]',
    }),
  )
  assert.equal(withEmptyLegacy.migratedFromLegacy, true)
  assert.deepEqual(withEmptyLegacy.state.lists[0].tasks, [])
})

test('storage read failures fall back to default state without crashing', () => {
  const throwingStorage = {
    getItem() {
      throw new Error('storage blocked')
    },
    setItem() {
      throw new Error('storage blocked')
    },
    removeItem() {
      throw new Error('storage blocked')
    },
  }

  const loaded = store.loadState(throwingStorage)

  assert.equal(loaded.state.lists.length, 1)
  assert.equal(loaded.state.lists[0].name, 'Tasks')
  assert.equal(
    store.saveState(throwingStorage, loaded.state, { removeLegacy: true }),
    false,
  )
})

test('valid stored lists take precedence over legacy data', () => {
  const state = makeState()
  const storage = new MemoryStorage({
    [store.STORAGE_KEY]: JSON.stringify(state),
    [store.LEGACY_STORAGE_KEY]: JSON.stringify([
      { id: 'legacy-1', text: 'Old task', done: false },
    ]),
  })

  const loaded = store.loadState(storage)

  assert.equal(loaded.migratedFromLegacy, false)
  assert.deepEqual(loaded.state, state)
})

test('saveState writes new key and removes legacy key only after successful save', () => {
  const legacyTasks = [{ id: 'legacy-1', text: 'Keep me', done: false }]
  const storage = new MemoryStorage({
    [store.LEGACY_STORAGE_KEY]: JSON.stringify(legacyTasks),
  })
  const loaded = store.loadState(storage)

  const saved = store.saveState(storage, loaded.state, {
    removeLegacy: loaded.migratedFromLegacy,
  })

  assert.equal(saved, true)
  assert.equal(storage.getItem(store.LEGACY_STORAGE_KEY), null)
  assert.deepEqual(
    JSON.parse(storage.getItem(store.STORAGE_KEY)),
    loaded.state,
  )
})

test('failed migrated save leaves legacy data intact and does not throw', () => {
  const legacyTasks = [{ id: 'legacy-1', text: 'Keep me', done: false }]
  const storage = new MemoryStorage({
    [store.LEGACY_STORAGE_KEY]: JSON.stringify(legacyTasks),
  })
  storage.setItem = () => {
    throw new Error('quota exceeded')
  }
  const loaded = store.loadState(storage)

  const saved = store.saveState(storage, loaded.state, {
    removeLegacy: loaded.migratedFromLegacy,
  })

  assert.equal(saved, false)
  assert.equal(
    storage.getItem(store.LEGACY_STORAGE_KEY),
    JSON.stringify(legacyTasks),
  )
})

test('legacy cleanup failure after a successful save does not throw', () => {
  const state = makeState()
  const storage = new MemoryStorage({
    [store.LEGACY_STORAGE_KEY]: '[]',
  })
  storage.removeItem = () => {
    throw new Error('cleanup failed')
  }

  const saved = store.saveState(storage, state, { removeLegacy: true })

  assert.equal(saved, true)
  assert.deepEqual(JSON.parse(storage.getItem(store.STORAGE_KEY)), state)
})

test('addList trims, appends, activates, and ignores blank names', () => {
  const state = makeState()
  const unchanged = store.addList(state, '   ', 'ignored')
  assert.equal(unchanged, state)

  const added = store.addList(state, '  Errands  ', 'errands')

  assert.deepEqual(
    added.lists.map((list) => list.id),
    ['work', 'home', 'errands'],
  )
  assert.equal(added.lists[2].name, 'Errands')
  assert.deepEqual(added.lists[2].tasks, [])
  assert.equal(added.activeListId, 'errands')
  assert.deepEqual(added.lists[0], state.lists[0])
})

test('renameList trims, ignores blank names, and preserves tasks and active list', () => {
  const state = makeState()
  const blank = store.renameList(state, 'work', '   ')
  assert.equal(blank, state)

  const renamed = store.renameList(state, 'work', '  Office  ')

  assert.equal(renamed.lists[0].name, 'Office')
  assert.deepEqual(renamed.lists[0].tasks, state.lists[0].tasks)
  assert.equal(renamed.activeListId, 'work')
})

test('switchList activates existing lists and ignores unknown ids', () => {
  const state = makeState()

  const switched = store.switchList(state, 'home')
  assert.equal(switched.activeListId, 'home')
  assert.deepEqual(switched.lists, state.lists)

  const unchanged = store.switchList(state, 'missing')
  assert.equal(unchanged, state)
})

test('deleteList protects the last list, preserves active on non-active delete, and falls back on active delete', () => {
  const state = makeState()

  const deleteNonActive = store.deleteList(state, 'home')
  assert.deepEqual(
    deleteNonActive.lists.map((list) => list.id),
    ['work'],
  )
  assert.equal(deleteNonActive.activeListId, 'work')

  const lastList = store.deleteList(deleteNonActive, 'work')
  assert.equal(lastList, deleteNonActive)

  const deleteActive = store.deleteList(state, 'work')
  assert.deepEqual(
    deleteActive.lists.map((list) => list.id),
    ['home'],
  )
  assert.equal(deleteActive.activeListId, 'home')
})

test('task operations are scoped to the active list', () => {
  const state = makeState()

  const added = store.addTask(state, '  New work task  ', 'work-0')
  assert.deepEqual(added.lists[0].tasks[0], {
    id: 'work-0',
    text: 'New work task',
    done: false,
  })
  assert.deepEqual(added.lists[1].tasks, state.lists[1].tasks)

  const ignored = store.addTask(state, '   ', 'ignored')
  assert.equal(ignored, state)

  const toggled = store.toggleTask(added, 'work-1')
  assert.equal(toggled.lists[0].tasks[1].done, true)
  assert.deepEqual(toggled.lists[1].tasks, state.lists[1].tasks)

  const removed = store.removeTask(toggled, 'work-2')
  assert.deepEqual(
    removed.lists[0].tasks.map((task) => task.id),
    ['work-0', 'work-1'],
  )
  assert.deepEqual(removed.lists[1].tasks, state.lists[1].tasks)

  const cleared = store.clearCompleted(toggled)
  assert.deepEqual(
    cleared.lists[0].tasks.map((task) => task.id),
    ['work-0'],
  )
  assert.deepEqual(cleared.lists[1].tasks, state.lists[1].tasks)
})

test('task operations fall back to first list when activeListId is invalid', () => {
  const state = {
    ...makeState(),
    activeListId: 'missing',
  }

  const updated = store.addTask(state, 'Fallback task', 'fallback-1')

  assert.equal(updated.lists[0].tasks[0].id, 'fallback-1')
  assert.equal(updated.activeListId, 'work')
})

test('HTML-like text is preserved as plain string data', () => {
  const state = makeState()
  const text = '<img src=x onerror=alert(1)> & <script>alert(1)</script>'
  const updated = store.addTask(state, text, 'html-1')
  const renamed = store.renameList(state, 'work', '<b>Work</b>')

  assert.equal(updated.lists[0].tasks[0].text, text)
  assert.equal(renamed.lists[0].name, '<b>Work</b>')
})
