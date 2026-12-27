const papers = [
  {
    title: 'Mamba: Linear-Time Sequence Modeling with Selective State Spaces',
    venue: 'arXiv · Sequence models',
    url: 'https://arxiv.org/abs/2312.00752',
    summary: 'An input-dependent state space model that processes sequences in linear time.',
  },
  {
    title: 'Direct Preference Optimization: Your Language Model is Secretly a Reward Model',
    venue: 'NeurIPS · Post-training',
    url: 'https://arxiv.org/abs/2305.18290',
    summary: 'A method for directly optimizing a language model from preference pairs.',
  },
  {
    title: 'Diffusion Policy: Visuomotor Policy Learning via Action Diffusion',
    venue: 'RSS · Robotics',
    url: 'https://arxiv.org/abs/2303.04137',
    summary: 'A visuomotor policy that uses a denoising diffusion process to generate actions.',
  },
  {
    title: 'LaMP: When Large Language Models Meet Personalization',
    venue: 'arXiv · Personalization',
    url: 'https://arxiv.org/abs/2304.11406',
    summary: 'A benchmark for evaluating language models on tasks that use a user’s history.',
  },
]

const layouts = {
  inbox: 'Scan compact rows and expand only the papers you want to read.',
  briefing: 'Start with one featured paper, then scan the rest of the feed.',
  reader: 'Keep the queue in view while reading a paper summary.',
}

const preview = document.querySelector('#preview')
const list = document.querySelector('#papers')
const feature = document.querySelector('#feature')
const detail = document.querySelector('#detail')
const search = document.querySelector('input')
let selected = null

function element(tag, text, className) {
  const node = document.createElement(tag)
  node.textContent = text
  if (className) node.className = className
  return node
}

function paperDetails(paper) {
  const link = element('a', 'Open paper ↗', 'open-paper')
  link.href = paper.url
  return [element('p', paper.venue, 'metadata'), element('h2', paper.title),
    element('p', paper.summary, 'summary'), link]
}

function render() {
  const layout = preview.dataset.layout
  const query = search.value.trim().toLowerCase()
  const matches = papers.filter(paper => `${paper.title} ${paper.venue}`.toLowerCase().includes(query))
  document.querySelector('#layout-description').textContent = layouts[layout]
  const featured = layout === 'briefing' ? matches.shift() : undefined
  if (!matches.includes(selected)) selected = layout === 'reader' ? matches[0] : null
  feature.hidden = !featured
  if (featured) feature.replaceChildren(...paperDetails(featured))
  detail.hidden = layout !== 'reader' || !selected
  if (!detail.hidden) detail.replaceChildren(...paperDetails(selected))
  document.querySelector('#empty').hidden = featured || matches.length > 0
  list.replaceChildren(...matches.map(paper => {
    const row = element('li', '')
    const button = element('button', paper.title)
    button.type = 'button'
    button.setAttribute('aria-pressed', String(selected === paper))
    button.addEventListener('click', () => {
      selected = layout !== 'reader' && selected === paper ? null : paper
      render()
      const index = matches.indexOf(paper)
      list.children[index]?.querySelector('button')?.focus()
    })
    row.append(element('p', paper.venue, 'metadata'), button)
    if (selected === paper && layout !== 'reader') {
      const [, , summary, link] = paperDetails(paper)
      row.append(summary, link)
    }
    return row
  }))
}

for (const button of document.querySelectorAll('nav button')) {
  button.addEventListener('click', () => {
    preview.dataset.layout = button.dataset.layout
    selected = null
    for (const option of document.querySelectorAll('nav button')) {
      option.setAttribute('aria-pressed', String(option === button))
    }
    render()
  })
}
search.addEventListener('input', render)
render()
