const { useEffect, useId, useMemo, useState } = React
const html = htm.bind(React.createElement)

const STORAGE_KEY = 'react-tasks'

const SAMPLE_TASKS = [
  { id: 'sample-1', text: 'Try the demo', done: true },
  { id: 'sample-2', text: 'Add your own task', done: false },
  { id: 'sample-3', text: 'Check it off', done: false },
]

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'done', label: 'Done' },
]

function loadTasks() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (!stored) return SAMPLE_TASKS
    const parsed = JSON.parse(stored)
    return Array.isArray(parsed) ? parsed : SAMPLE_TASKS
  } catch {
    return SAMPLE_TASKS
  }
}

function App() {
  const [tasks, setTasks] = useState(loadTasks)
  const [draft, setDraft] = useState('')
  const [filter, setFilter] = useState('all')
  const inputId = useId()

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks))
  }, [tasks])

  const visibleTasks = useMemo(() => {
    if (filter === 'active') return tasks.filter((task) => !task.done)
    if (filter === 'done') return tasks.filter((task) => task.done)
    return tasks
  }, [tasks, filter])

  const remaining = tasks.filter((task) => !task.done).length
  const completed = tasks.length - remaining

  function addTask(event) {
    event.preventDefault()
    const text = draft.trim()
    if (!text) return
    setTasks((current) => [
      { id: crypto.randomUUID(), text, done: false },
      ...current,
    ])
    setDraft('')
  }

  function toggleTask(id) {
    setTasks((current) =>
      current.map((task) =>
        task.id === id ? { ...task, done: !task.done } : task,
      ),
    )
  }

  function removeTask(id) {
    setTasks((current) => current.filter((task) => task.id !== id))
  }

  function clearCompleted() {
    setTasks((current) => current.filter((task) => !task.done))
  }

  return html`
    <main className="app">
      <section className="card" aria-labelledby="app-title">
        <header className="header">
          <div>
            <p className="eyebrow">To do list</p>
            <h1 id="app-title">Tasks</h1>
          </div>
          <div className="stats" aria-label=${remaining + ' tasks remaining'}>
            <span className="stats-number">${remaining}</span>
            <span className="stats-label">
              ${remaining === 1 ? 'task left' : 'tasks left'}
            </span>
          </div>
        </header>

        <form className="add-form" onSubmit=${addTask}>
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
                  onClick=${() => toggleTask(task.id)}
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
                  onClick=${() => removeTask(task.id)}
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
            onClick=${clearCompleted}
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
