const { useEffect, useId, useMemo, useRef, useState } = React
const html = htm.bind(React.createElement)
const {
  addList,
  addTask: addTaskToState,
  clearCompleted: clearCompletedTasks,
  deleteList,
  getActiveList,
  loadState,
  removeTask: removeTaskFromState,
  renameList,
  saveState,
  switchList,
  toggleTask: toggleTaskInState,
} = TaskStore

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'done', label: 'Done' },
]

function getStorage() {
  try {
    return globalThis.localStorage
  } catch {
    return null
  }
}

function App() {
  const [initialLoad] = useState(() => loadState(getStorage()))
  const [state, setState] = useState(() => ({
    lists: initialLoad.state.lists,
    activeListId: initialLoad.state.activeListId,
  }))
  const migratedFromLegacyRef = useRef(initialLoad.migratedFromLegacy)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState('all')
  const [newListName, setNewListName] = useState('')
  const [isRenaming, setIsRenaming] = useState(false)
  const [renameDraft, setRenameDraft] = useState('')
  const inputId = useId()
  const newListInputId = useId()
  const renameInputId = useId()

  const { lists, activeListId } = state
  const activeList = getActiveList(state)
  const activeTasks = activeList.tasks

  useEffect(() => {
    const saved = saveState(
      getStorage(),
      { lists, activeListId },
      { removeLegacy: migratedFromLegacyRef.current },
    )
    if (saved && migratedFromLegacyRef.current) {
      migratedFromLegacyRef.current = false
    }
  }, [lists, activeListId])

  useEffect(() => {
    if (!isRenaming) return undefined

    function handleRenameKeyDown(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      setIsRenaming(false)
      setRenameDraft('')
    }

    document.addEventListener('keydown', handleRenameKeyDown)
    return () => document.removeEventListener('keydown', handleRenameKeyDown)
  }, [isRenaming])

  const visibleTasks = useMemo(() => {
    if (filter === 'active') return activeTasks.filter((task) => !task.done)
    if (filter === 'done') return activeTasks.filter((task) => task.done)
    return activeTasks
  }, [activeTasks, filter])

  const remaining = activeTasks.filter((task) => !task.done).length
  const completed = activeTasks.length - remaining

  function handleAddTask(event) {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    setState((current) => addTaskToState(current, text))
    setDraft('')
  }

  function handleToggleTask(id) {
    setState((current) => toggleTaskInState(current, id))
  }

  function handleRemoveTask(id) {
    setState((current) => removeTaskFromState(current, id))
  }

  function handleClearCompleted() {
    setState((current) => clearCompletedTasks(current))
  }

  function handleSwitchList(listId) {
    if (listId === activeList.id) return
    setState((current) => switchList(current, listId))
    setIsRenaming(false)
    setRenameDraft('')
  }

  function handleAddList(event) {
    event.preventDefault()
    const name = newListName.trim()
    if (!name) return
    // Creating a list activates it like a list switch, so task draft and filter
    // state are intentionally left untouched; only the new-list input resets.
    setState((current) => addList(current, name))
    setNewListName('')
    setIsRenaming(false)
    setRenameDraft('')
  }

  function startRename() {
    setIsRenaming(true)
    setRenameDraft(activeList.name)
  }

  function cancelRename() {
    setIsRenaming(false)
    setRenameDraft('')
  }

  function handleRenameList(event) {
    event.preventDefault()
    const name = renameDraft.trim()
    if (!name) {
      // Leave the previous name unchanged and keep the editor open with the
      // submitted value so the user can correct it or explicitly cancel.
      return
    }
    const targetId = activeList.id
    setState((current) => renameList(current, targetId, name))
    setIsRenaming(false)
    setRenameDraft('')
  }

  function handleDeleteList() {
    if (lists.length <= 1) return
    const targetId = activeList.id
    setState((current) => deleteList(current, targetId))
    setIsRenaming(false)
    setRenameDraft('')
  }

  return html`
    <main className="app">
      <section className="card" aria-labelledby="app-title">
        <header className="header">
          <div>
            <p className="eyebrow">To do list</p>
            <h1 id="app-title">Tasks</h1>
          </div>
          <div
            className="stats"
            aria-label=${`${remaining} ${remaining === 1 ? 'task' : 'tasks'} remaining`}
          >
            <span className="stats-number">${remaining}</span>
            <span className="stats-label">
              ${remaining === 1 ? 'task left' : 'tasks left'}
            </span>
          </div>
        </header>

        <section className="lists-panel" aria-label="Task list management">
          <div className="list-switcher" role="group" aria-label="Task lists">
            ${lists.map(
              (list) => html`
                <button
                  key=${list.id}
                  type="button"
                  className=${list.id === activeList.id
                    ? 'list-tab active'
                    : 'list-tab'}
                  aria-pressed=${list.id === activeList.id}
                  onClick=${() => handleSwitchList(list.id)}
                >
                  ${list.name}
                </button>
              `,
            )}
          </div>

          ${isRenaming
            ? html`
                <form className="rename-form" onSubmit=${handleRenameList}>
                  <label className="sr-only" htmlFor=${renameInputId}>
                    Rename list
                  </label>
                  <input
                    id=${renameInputId}
                    className="list-input"
                    type="text"
                    value=${renameDraft}
                    onInput=${(event) => setRenameDraft(event.target.value)}
                    autoFocus=${true}
                  />
                  <button className="list-action-button primary" type="submit">
                    Save
                  </button>
                  <button
                    className="list-action-button"
                    type="button"
                    onClick=${cancelRename}
                  >
                    Cancel
                  </button>
                </form>
              `
            : html`
                <div className="list-controls">
                  <button
                    className="list-action-button"
                    type="button"
                    onClick=${startRename}
                    aria-label=${'Rename list "' + activeList.name + '"'}
                  >
                    Rename list
                  </button>
                  <button
                    className="list-action-button danger"
                    type="button"
                    onClick=${handleDeleteList}
                    disabled=${lists.length <= 1}
                    aria-label=${'Delete list "' + activeList.name + '"'}
                  >
                    Delete list
                  </button>
                </div>
              `}

          <form className="add-list-form" onSubmit=${handleAddList}>
            <label className="sr-only" htmlFor=${newListInputId}>
              New list name
            </label>
            <input
              id=${newListInputId}
              className="list-input"
              type="text"
              placeholder="New list name"
              value=${newListName}
              onInput=${(event) => setNewListName(event.target.value)}
              autoComplete="off"
            />
            <button className="list-add-button" type="submit">
              Add list
            </button>
          </form>
        </section>

        <form className="add-form" onSubmit=${handleAddTask}>
          <label className="sr-only" htmlFor=${inputId}>New task</label>
          <input
            id=${inputId}
            className="add-input"
            type="text"
            placeholder="Jot your tasks down"
            value=${draft}
            onInput=${(event) => setDraft(event.target.value)}
            autoComplete="off"
          />
          <button className="add-button" type="submit" disabled=${!draft.trim()}>
            Add
          </button>
        </form>

        <ul className="task-list">
          ${visibleTasks.map(
            (task) => html`
              <li key=${task.id} className=${task.done ? 'task done' : 'task'}>
                <button
                  className="check"
                  type="button"
                  role="checkbox"
                  aria-checked=${task.done}
                  aria-label=${'Mark "' +
                  task.text +
                  '" as ' +
                  (task.done ? 'not done' : 'done')}
                  onClick=${() => handleToggleTask(task.id)}
                >
                  <svg viewBox="0 0 16 16" aria-hidden="true">
                    <path
                      d="M2.5 8.5l3.3 3.3 7.7-8"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    ></path>
                  </svg>
                </button>
                <span className="task-text">${task.text}</span>
                <button
                  className="delete"
                  type="button"
                  aria-label=${'Delete "' + task.text + '"'}
                  onClick=${() => handleRemoveTask(task.id)}
                >
                  ×
                </button>
              </li>
            `,
          )}
          ${visibleTasks.length === 0 &&
          html`
            <li className="empty">
              ${filter === 'done'
                ? 'Nothing completed yet.'
                : 'All clear. Add a task above.'}
            </li>
          `}
        </ul>

        <footer className="footer">
          <div className="filters" role="group" aria-label="Filter tasks">
            ${FILTERS.map(
              (option) => html`
                <button
                  key=${option.id}
                  type="button"
                  className=${filter === option.id ? 'filter active' : 'filter'}
                  aria-pressed=${filter === option.id}
                  onClick=${() => setFilter(option.id)}
                >
                  ${option.label}
                </button>
              `,
            )}
          </div>
          <button
            className="clear"
            type="button"
            onClick=${handleClearCompleted}
            disabled=${completed === 0}
          >
            Clear done
          </button>
        </footer>
      </section>

      <p className="note">
        Built with React + htm. Tasks persist in <code>localStorage</code>.
      </p>
    </main>
  `
}

ReactDOM.createRoot(document.getElementById('root')).render(html`<${App} />`)
