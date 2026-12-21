import { createElement, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Activity, ArrowDownToLine, ArrowRight, BookMarked, BookOpen, Check, ChevronDown, CircleHelp,
  Copy, FilePlus2, FileText, Filter, FlaskConical, FolderOpen, LayoutDashboard, LogOut, Menu,
  MessageSquare, Moon, Paperclip, Plus, Search, ShieldCheck, SlidersHorizontal, Star, Sun,
  Trash2, Upload, User, Users, X, Clock3, Layers3, Sparkles, AlertTriangle, Pencil, ExternalLink,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { categories, categoryFields, contributionTargets, statuses, titleField, type Category, type Comment, type Finding, type FindingHistory, type ManuscriptReference, type Researcher, type Status } from './lib/types'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './App.css'

type View = 'Overview' | 'All findings' | 'Reference library' | 'Project files' | 'Activity'
type FindingDraft = { category: Category; title: string; details: Record<string, string>; status: Status }
type WorkspaceComment = Comment & { updated_at?: string }
type WorkspaceSettings = {
  project_name: string
  project_subtitle: string
  researcher_count: number
  targets: Record<Category, number>
}
type LibraryReference = ManuscriptReference & {
  summary?: string | null
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
  added_by?: string | null
  researcher?: Researcher
}
type ProjectFileCategory = 'Manuscript Version' | 'Supplementary Files' | 'Explanatory File' | 'Data & Figures' | 'Other'
type ProjectFile = {
  id: string
  title: string
  category: ProjectFileCategory
  version_label: string | null
  description: string | null
  file_path: string
  file_name: string
  file_size: number | null
  is_latest: boolean
  uploaded_by: string | null
  created_at: string
  uploader?: Researcher
}

const projectFileCategories: ProjectFileCategory[] = ['Manuscript Version', 'Supplementary Files', 'Explanatory File', 'Data & Figures', 'Other']
const STORAGE_BUCKET = 'workspace-files'

const defaultWorkspaceSettings: WorkspaceSettings = {
  project_name: 'Manuscript project',
  project_subtitle: 'Advisor review',
  researcher_count: 1,
  targets: { ...contributionTargets },
}

const initialDraft = (category: Category = categories[0]): FindingDraft => ({ category, title: '', details: {}, status: 'Not Started' })
const initials = (name = 'User') => name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
const categoryIcon = (category: Category) => category === categories[0] ? Sparkles : category === categories[1] ? BookOpen : category === categories[2] ? AlertTriangle : category === categories[3] ? FlaskConical : FilePlus2
const todayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()).toUpperCase()

function formatFileSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function buildStoragePath(folder: string, userId: string, filename: string) {
  const ext = filename.includes('.') ? filename.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin' : 'bin'
  return `${folder}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
}

function normalizeSettings(raw: Partial<WorkspaceSettings> | null | undefined): WorkspaceSettings {
  const mergedTargets = { ...contributionTargets }
  if (raw?.targets && typeof raw.targets === 'object') {
    for (const category of categories) {
      const value = Number((raw.targets as Record<string, unknown>)[category])
      if (Number.isFinite(value) && value >= 0) mergedTargets[category] = Math.round(value)
    }
  }
  const researcherCount = Number(raw?.researcher_count)
  return {
    project_name: raw?.project_name?.trim() || defaultWorkspaceSettings.project_name,
    project_subtitle: raw?.project_subtitle?.trim() || defaultWorkspaceSettings.project_subtitle,
    researcher_count: Number.isFinite(researcherCount) && researcherCount >= 1 ? Math.round(researcherCount) : defaultWorkspaceSettings.researcher_count,
    targets: mergedTargets,
  }
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [signUp, setSignUp] = useState(false)
  const [authError, setAuthError] = useState('')
  const [researchers, setResearchers] = useState<Researcher[]>([])
  const [findings, setFindings] = useState<Finding[]>([])
  const [manuscriptReferences, setManuscriptReferences] = useState<LibraryReference[]>([])
  const [projectFiles, setProjectFiles] = useState<ProjectFile[]>([])
  const [settings, setSettings] = useState<WorkspaceSettings>(defaultWorkspaceSettings)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [view, setView] = useState<View>('Overview')
  const [selectedCategory, setSelectedCategory] = useState('All categories')
  const [selectedStatus, setSelectedStatus] = useState('All statuses')
  const [selectedResearcher, setSelectedResearcher] = useState('All members')
  const [sectionFilter, setSectionFilter] = useState('All sections')
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [showGoals, setShowGoals] = useState(false)
  const [showRefForm, setShowRefForm] = useState(false)
  const [editingRef, setEditingRef] = useState<LibraryReference | null>(null)
  const [showFileForm, setShowFileForm] = useState(false)
  const [showMerged, setShowMerged] = useState(false)
  const [editing, setEditing] = useState<Finding | null>(null)
  const [draft, setDraft] = useState<FindingDraft>(initialDraft())
  const [saving, setSaving] = useState(false)
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null)
  const [comments, setComments] = useState<WorkspaceComment[]>([])
  const [history, setHistory] = useState<FindingHistory[]>([])
  const [commentText, setCommentText] = useState('')
  const [commentLoading, setCommentLoading] = useState(false)
  const [darkMode, setDarkMode] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [yearFilter, setYearFilter] = useState('All years')
  const [severityFilter, setSeverityFilter] = useState('All severities')
  const [verificationFilter, setVerificationFilter] = useState('All verification')
  const searchInput = useRef<HTMLInputElement>(null)
  const detailIdRef = useRef<string | null>(null)
  const researchersRef = useRef<Researcher[]>([])

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setView('All findings')
        window.setTimeout(() => searchInput.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])

  const currentUser = session?.user
  const currentUserId = currentUser?.id
  const myProfile = researchers.find((person) => person.id === currentUserId)
  const isAdmin = myProfile?.role === 'admin'
  const detail = useMemo(
    () => (selectedDetailId ? findings.find((item) => item.id === selectedDetailId) ?? null : null),
    [findings, selectedDetailId],
  )

  const perResearcherTarget = useMemo(
    () => categories.reduce((sum, category) => sum + (settings.targets[category] ?? contributionTargets[category]), 0),
    [settings.targets],
  )
  const totalProjectTarget = Math.max(1, perResearcherTarget * Math.max(1, settings.researcher_count))

  const loadWorkspace = useCallback(async () => {
    if (!supabase || !currentUserId) return
    setLoading(true)
    setError('')
    const [peopleResult, findingsResult, referencesResult, settingsResult, filesResult] = await Promise.all([
      supabase.from('researchers').select('*').order('created_at'),
      supabase.from('findings').select('*').order('updated_at', { ascending: false }),
      supabase.from('manuscript_references').select('*').order('created_at', { ascending: false }),
      supabase.from('workspace_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('project_files').select('*').order('created_at', { ascending: false }),
    ])
    if (peopleResult.error || findingsResult.error || referencesResult.error) {
      setError(peopleResult.error?.message ?? findingsResult.error?.message ?? referencesResult.error?.message ?? 'Could not load workspace data.')
      setLoading(false)
      return
    }
    if (!settingsResult.error && settingsResult.data) {
      setSettings(normalizeSettings(settingsResult.data as Partial<WorkspaceSettings>))
    }
    const people = (peopleResult.data ?? []) as Researcher[]
    researchersRef.current = people
    const peopleById = new Map(people.map((person) => [person.id, person]))
    setResearchers(people)
    setManuscriptReferences(((referencesResult.data ?? []) as LibraryReference[]).map((ref) => ({
      ...ref,
      researcher: ref.added_by ? peopleById.get(ref.added_by) : undefined,
    })))
    if (!filesResult.error) {
      setProjectFiles(((filesResult.data ?? []) as ProjectFile[]).map((item) => ({
        ...item,
        uploader: item.uploaded_by ? peopleById.get(item.uploaded_by) : undefined,
      })))
    }
    setFindings(((findingsResult.data ?? []) as Finding[]).map((finding) => ({
      ...finding,
      researcher: peopleById.get(finding.author_id),
      claimant: finding.claimed_by ? peopleById.get(finding.claimed_by) ?? null : null,
    })))
    setLoading(false)
  }, [currentUserId])

  const loadComments = useCallback(async (findingId: string) => {
    if (!supabase) return
    const { data, error: commentError } = await supabase.from('finding_comments').select('*').eq('finding_id', findingId).order('created_at')
    if (commentError) {
      setError(commentError.message)
      return
    }
    const peopleById = new Map(researchersRef.current.map((person) => [person.id, person]))
    setComments(((data ?? []) as WorkspaceComment[]).map((comment) => ({ ...comment, researcher: peopleById.get(comment.author_id) })))
  }, [])

  useEffect(() => {
    detailIdRef.current = selectedDetailId
  }, [selectedDetailId])

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      return
    }
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setAuthError(sessionError.message)
      setSession(data.session)
      setAuthLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthLoading(false)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !currentUserId) return
    void loadWorkspace()
    const channel = supabase.channel(`workspace-${currentUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'findings' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'manuscript_references' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_files' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workspace_settings' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'finding_comments' }, () => {
        if (detailIdRef.current) void loadComments(detailIdRef.current)
      })
      .subscribe()
    return () => { void supabase?.removeChannel(channel) }
  }, [currentUserId, loadWorkspace, loadComments])

  useEffect(() => {
    if (selectedDetailId) void loadComments(selectedDetailId)
    else setComments([])
  }, [selectedDetailId, loadComments])

  useEffect(() => {
    if (!supabase || !selectedDetailId) {
      setHistory([])
      return
    }
    supabase.from('finding_history').select('*').eq('finding_id', selectedDetailId).order('created_at', { ascending: false }).then(({ data, error: historyError }) => {
      if (historyError) setError(historyError.message)
      else {
        const peopleById = new Map(researchers.map((person) => [person.id, person]))
        setHistory(((data ?? []) as FindingHistory[]).map((item) => ({ ...item, editor: peopleById.get(item.editor_id) })))
      }
    })
  }, [selectedDetailId, detail?.updated_at, researchers])

  const activeFindings = useMemo(() => findings.filter((finding) => !finding.merged_into), [findings])
  const filteredFindings = useMemo(() => (showMerged ? findings : activeFindings).filter((finding) => {
    const text = `${finding.title} ${Object.values(finding.details).join(' ')}`.toLowerCase()
    const categoryMatch = selectedCategory === 'All categories' || finding.category === selectedCategory
    const statusMatch = selectedStatus === 'All statuses' || finding.status === selectedStatus
    const researcherMatch = selectedResearcher === 'All members' || finding.author_id === selectedResearcher
    const sectionValue = finding.section || finding.details.section || finding.details.location || ''
    const sectionMatch = sectionFilter === 'All sections' || sectionValue === sectionFilter
    const yearMatch = yearFilter === 'All years' || finding.details.year === yearFilter
    const severityMatch = severityFilter === 'All severities' || finding.details.severity === severityFilter
    const verificationMatch = verificationFilter === 'All verification' || (finding.details.verification || 'Awaiting verification') === verificationFilter
    return text.includes(search.toLowerCase()) && categoryMatch && statusMatch && researcherMatch && sectionMatch && yearMatch && severityMatch && verificationMatch
  }), [findings, activeFindings, showMerged, search, selectedCategory, selectedStatus, selectedResearcher, sectionFilter, yearFilter, severityFilter, verificationFilter])

  const completedCount = activeFindings.filter((finding) => ['Completed', 'Accepted'].includes(finding.status)).length
  const completion = Math.min(100, Math.round((completedCount / totalProjectTarget) * 100))
  const duplicateDois = useMemo(() => {
    const doiCounts = new Map<string, number>()
    activeFindings.filter((finding) => finding.category === 'New Scientific References').forEach((finding) => {
      const doi = normalizeDoi(finding.details.doi)
      if (doi) doiCounts.set(doi, (doiCounts.get(doi) ?? 0) + 1)
    })
    const existingDois = new Set(manuscriptReferences.map((reference) => normalizeDoi(reference.doi)).filter(Boolean))
    const manuscriptMatches = activeFindings.filter((finding) => finding.category === 'New Scientific References' && existingDois.has(normalizeDoi(finding.details.doi))).length
    return [...doiCounts.values()].filter((count) => count > 1).length + manuscriptMatches
  }, [activeFindings, manuscriptReferences])

  const openStorageFile = async (filePath: string, downloadName?: string) => {
    if (!supabase) return
    const { data, error: urlError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(filePath, 3600, downloadName ? { download: downloadName } : undefined)
    if (urlError || !data?.signedUrl) {
      setError(urlError?.message ?? 'Could not open file.')
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setNotice(label)
    } catch {
      setError('Could not copy to clipboard.')
    }
  }

  const openNew = (category: Category = categories[0]) => {
    setEditing(null)
    setDraft(initialDraft(category))
    setShowForm(true)
    setError('')
  }
  const openEdit = (finding: Finding) => {
    const { [titleField(finding.category).key]: title = '', ...details } = finding.details
    setEditing(finding)
    setDraft({ category: finding.category, title: finding.title || title, details, status: finding.status })
    setShowForm(true)
    setError('')
  }
  const saveFinding = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !currentUserId) return
    setError('')
    if (draft.category === 'New Scientific References') {
      const doi = normalizeDoi(draft.details.doi)
      if (doi && manuscriptReferences.some((reference) => normalizeDoi(reference.doi) === doi)) {
        setError('This DOI is already in the reference library. Add a different new paper.')
        return
      }
      if (draft.details.verification === 'Verified' && !draft.details.url?.trim()) {
        setError('Add the publisher or DOI URL before marking this reference verified.')
        return
      }
    }
    setSaving(true)
    const detailPayload = { ...draft.details, [titleField(draft.category).key]: draft.title }
    if (draft.category === 'New Scientific References' && !detailPayload.verification) detailPayload.verification = 'Awaiting verification'
    const payload = {
      category: draft.category,
      title: draft.title.trim(),
      details: detailPayload,
      status: draft.status,
      severity: detailPayload.severity || null,
      section: detailPayload.section || detailPayload.location || null,
    }
    const result = editing
      ? await supabase.from('findings').update(payload).eq('id', editing.id).select().single()
      : await supabase.from('findings').insert({ ...payload, author_id: currentUserId }).select().single()
    if (result.error) {
      setError(result.error.message)
      setSaving(false)
      return
    }
    setNotice(editing ? 'Finding updated successfully.' : 'Finding added to the research portal.')
    setShowForm(false)
    setSaving(false)
    await loadWorkspace()
  }

  const saveLibraryReference = async (input: {
    id?: string; title: string; authors: string; year: string; journal: string; doi: string; summary: string
    file: File | null; removeFile: boolean; existingFilePath?: string | null; existingFileName?: string | null; existingFileSize?: number | null
  }) => {
    if (!supabase || !currentUserId) return 'Session unavailable.'
    const cleanDoi = normalizeDoi(input.doi)
    if (cleanDoi && manuscriptReferences.some((item) => item.id !== input.id && normalizeDoi(item.doi) === cleanDoi)) {
      return 'This DOI already exists in the reference library.'
    }
    let filePath = input.existingFilePath ?? null
    let fileName = input.existingFileName ?? null
    let fileSize = input.existingFileSize ?? null

    if (input.removeFile && filePath) {
      await supabase.storage.from(STORAGE_BUCKET).remove([filePath])
      filePath = null
      fileName = null
      fileSize = null
    }
    if (input.file) {
      const nextPath = buildStoragePath('references', currentUserId, input.file.name)
      const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(nextPath, input.file, { upsert: false })
      if (uploadError) return uploadError.message
      if (filePath) await supabase.storage.from(STORAGE_BUCKET).remove([filePath])
      filePath = nextPath
      fileName = input.file.name
      fileSize = input.file.size
    }

    const parsedYear = input.year.trim() ? Number(input.year.trim()) : null
    const payload = {
      title: input.title.trim(),
      authors: input.authors.trim() || null,
      year: Number.isFinite(parsedYear) ? parsedYear : null,
      journal: input.journal.trim() || null,
      doi: cleanDoi || null,
      summary: input.summary.trim() || null,
      file_path: filePath,
      file_name: fileName,
      file_size: fileSize,
    }

    const result = input.id
      ? await supabase.from('manuscript_references').update(payload).eq('id', input.id)
      : await supabase.from('manuscript_references').insert({ ...payload, added_by: currentUserId })

    if (result.error) return result.error.message
    setNotice(input.id ? 'Reference updated in library.' : 'Reference added to library.')
    await loadWorkspace()
    return ''
  }

  const deleteLibraryReference = async (ref: LibraryReference) => {
    if (!supabase) return
    if (!window.confirm(`Remove "${ref.title}" from the reference library?`)) return
    if (ref.file_path) {
      await supabase.storage.from(STORAGE_BUCKET).remove([ref.file_path])
    }
    const { error: deleteError } = await supabase.from('manuscript_references').delete().eq('id', ref.id)
    if (deleteError) setError(deleteError.message)
    else {
      setNotice('Reference removed from library.')
      await loadWorkspace()
    }
  }

  const uploadProjectFile = async (input: {
    title: string; category: ProjectFileCategory; version_label: string; description: string; is_latest: boolean; file: File
  }) => {
    if (!supabase || !currentUserId) return 'Session unavailable.'
    const path = buildStoragePath('project-files', currentUserId, input.file.name)
    const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(path, input.file, { upsert: false })
    if (uploadError) return uploadError.message
    const { error: insertError } = await supabase.from('project_files').insert({
      title: input.title.trim(),
      category: input.category,
      version_label: input.version_label.trim() || null,
      description: input.description.trim() || null,
      file_path: path,
      file_name: input.file.name,
      file_size: input.file.size,
      is_latest: input.category === 'Manuscript Version' ? input.is_latest : false,
      uploaded_by: currentUserId,
    })
    if (insertError) {
      await supabase.storage.from(STORAGE_BUCKET).remove([path])
      return insertError.message
    }
    setNotice('File uploaded to project files.')
    await loadWorkspace()
    return ''
  }

  const markLatestVersion = async (item: ProjectFile) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('project_files').update({ is_latest: true }).eq('id', item.id)
    if (updateError) setError(updateError.message)
    else {
      setNotice('Updated latest manuscript version.')
      await loadWorkspace()
    }
  }

  const deleteProjectFile = async (item: ProjectFile) => {
    if (!supabase) return
    if (!window.confirm(`Delete "${item.title}"?`)) return
    await supabase.storage.from(STORAGE_BUCKET).remove([item.file_path])
    const { error: deleteError } = await supabase.from('project_files').delete().eq('id', item.id)
    if (deleteError) setError(deleteError.message)
    else {
      setNotice('File deleted.')
      await loadWorkspace()
    }
  }

  const updateStatus = async (finding: Finding, status: Status) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('findings').update({ status }).eq('id', finding.id)
    if (updateError) setError(updateError.message)
    else {
      setNotice(`Status updated to ${status}.`)
      await loadWorkspace()
    }
  }

  const claimFinding = async (finding: Finding) => {
    if (!supabase) return
    const { error: claimError } = await supabase.rpc('claim_finding', { finding_id: finding.id })
    if (claimError) setError(claimError.message)
    else {
      setNotice(finding.claimed_by === currentUserId ? 'Claim released.' : 'Marked as in progress.')
      await loadWorkspace()
    }
  }

  const addComment = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !currentUserId || !detail || !commentText.trim()) return
    setCommentLoading(true)
    const { error: addError } = await supabase.from('finding_comments').insert({ finding_id: detail.id, author_id: currentUserId, body: commentText.trim() })
    setCommentLoading(false)
    if (addError) setError(addError.message)
    else {
      setCommentText('')
      await loadComments(detail.id)
    }
  }

  const editComment = async (commentId: string, body: string) => {
    if (!supabase || !detail || !body.trim()) return false
    const { error: updateError } = await supabase.from('finding_comments').update({ body: body.trim() }).eq('id', commentId)
    if (updateError) {
      setError(updateError.message)
      return false
    }
    setNotice('Comment updated.')
    await loadComments(detail.id)
    return true
  }

  const deleteComment = async (commentId: string) => {
    if (!supabase || !detail) return
    if (!window.confirm('Delete this comment?')) return
    const { error: deleteError } = await supabase.from('finding_comments').delete().eq('id', commentId)
    if (deleteError) setError(deleteError.message)
    else {
      setNotice('Comment deleted.')
      await loadComments(detail.id)
    }
  }

  const saveProfile = async (displayName: string, newPassword: string) => {
    if (!supabase || !currentUserId) return 'Session unavailable.'
    const trimmed = displayName.trim()
    if (!trimmed) return 'Display name cannot be empty.'
    const { error: profileError } = await supabase.from('researchers').update({ display_name: trimmed }).eq('id', currentUserId)
    if (profileError) return profileError.message
    const authPayload: { data: { display_name: string }; password?: string } = { data: { display_name: trimmed } }
    if (newPassword) authPayload.password = newPassword
    const { error: authUpdateError } = await supabase.auth.updateUser(authPayload)
    if (authUpdateError) return authUpdateError.message
    setNotice(newPassword ? 'Profile and password updated.' : 'Profile updated.')
    await loadWorkspace()
    return ''
  }

  const saveWorkspaceSettings = async (next: WorkspaceSettings) => {
    if (!supabase) return 'Session unavailable.'
    const normalized = normalizeSettings(next)
    const { error: settingsError } = await supabase
      .from('workspace_settings')
      .update({
        project_name: normalized.project_name,
        project_subtitle: normalized.project_subtitle,
        researcher_count: normalized.researcher_count,
        targets: normalized.targets,
      })
      .eq('id', 1)
    if (settingsError) return settingsError.message
    setSettings(normalized)
    setNotice('Project goals updated.')
    return ''
  }

  const mergeFinding = async (source: Finding, targetId: string) => {
    const target = activeFindings.find((finding) => finding.id === targetId)
    if (!target || !supabase) return
    if (!window.confirm(`Preserve "${source.title}" as a duplicate of "${target.title}"? Its original record and comments will remain available.`)) return
    const { error: mergeError } = await supabase.rpc('merge_findings', { source_id: source.id, target_id: target.id })
    if (mergeError) setError(mergeError.message)
    else {
      setNotice('Duplicate linked to the selected finding; original record and comments are preserved.')
      await loadWorkspace()
      setSelectedDetailId(null)
    }
  }

  const exportData = (format: 'csv' | 'json' | 'report') => {
    const rows = activeFindings
    let content = ''
    let mime = 'text/plain'
    let filename = 'research-portal'
    if (format === 'json') {
      content = JSON.stringify(rows, null, 2)
      mime = 'application/json'
      filename += '.json'
    } else if (format === 'csv') {
      const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
      content = ['id,category,title,author,status,severity,section,created_at,updated_at,details',
        ...rows.map((finding) => [finding.id, finding.category, finding.title, finding.researcher?.display_name, finding.status, finding.severity, finding.section, finding.created_at, finding.updated_at, JSON.stringify(finding.details)].map(quote).join(','))].join('\n')
      mime = 'text/csv'
      filename += '.csv'
    } else {
      content = `RESEARCH PROGRESS REPORT\nProject: ${settings.project_name}\nGenerated ${new Date().toLocaleString()}\n\nSUMMARY\n${activeFindings.length} findings · ${completedCount} completed or accepted · ${completion}% complete (target: ${totalProjectTarget})\n\nFINDINGS\n${rows.map((finding, index) => `${index + 1}. [${finding.category}] ${finding.title}\n   Author: ${finding.researcher?.display_name ?? 'Unknown'} | Status: ${finding.status}${finding.section ? ` | Section: ${finding.section}` : ''}\n   ${Object.entries(finding.details).filter(([key, value]) => value && key !== titleField(finding.category).key).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value}`).join('\n   ')}\n`).join('\n')}`
      filename += '-report.txt'
    }
    const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setAuthError('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '')
    const password = String(form.get('password') ?? '')
    const result = signUp
      ? await supabase.auth.signUp({ email, password, options: { data: { display_name: String(form.get('name') ?? '').trim() } } })
      : await supabase.auth.signInWithPassword({ email, password })
    if (result.error) setAuthError(result.error.message)
    else if (signUp && !result.data.session) setAuthError('Check your email for a confirmation link, then sign in.')
  }

  const signOut = async () => { await supabase?.auth.signOut() }

  if (!isSupabaseConfigured) return <SetupScreen />
  if (authLoading) return <div className="loading-screen"><div className="loader" /><span>Opening your research portal…</span></div>
  if (!session) return <AuthScreen signUp={signUp} setSignUp={setSignUp} onSubmit={signIn} error={authError} />

  const navItems: { name: View; icon: typeof LayoutDashboard; count?: number }[] = [
    { name: 'Overview', icon: LayoutDashboard },
    { name: 'All findings', icon: Layers3, count: activeFindings.length },
    { name: 'Reference library', icon: BookMarked, count: manuscriptReferences.length },
    { name: 'Project files', icon: FolderOpen, count: projectFiles.length },
    { name: 'Activity', icon: Activity },
  ]

  return (
    <div className={`app-shell ${darkMode ? 'dark-mode' : ''}`}>
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><div className="brand-mark"><FlaskConical size={20} /></div><div><strong>Papertrail</strong><span>RESEARCH PORTAL</span></div><button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button></div>
        <button type="button" className="workspace-switch" onClick={() => { setShowGoals(true); setMobileNav(false) }} title="Project goals & settings">
          <div className="workspace-icon">{initials(settings.project_name) || 'MP'}</div>
          <div><strong>{settings.project_name}</strong><span>{settings.project_subtitle}</span></div>
          <SlidersHorizontal size={16} />
        </button>
        <p className="side-label">WORKSPACE</p>
        <nav className="side-nav">
          {navItems.map(({ name, icon: Icon, count }) => (
            <button key={name} className={view === name ? 'active' : ''} onClick={() => { setView(name); setMobileNav(false) }}>
              <Icon size={18} />
              <span>{name}</span>
              {typeof count === 'number' && <b className="nav-count">{count}</b>}
            </button>
          ))}
        </nav>
        <p className="side-label category-label">CATEGORIES</p>
        <div className="category-nav">
          {categories.map((category) => {
            const Icon = categoryIcon(category)
            return <button key={category} className={selectedCategory === category && view === 'All findings' ? 'active' : ''} onClick={() => { setSelectedCategory(category); setView('All findings'); setMobileNav(false) }}><Icon size={16} /><span>{category}</span><b>{activeFindings.filter((finding) => finding.category === category).length}</b></button>
          })}
        </div>
        <div className="sidebar-bottom">
          <div className="team-mini"><div className="team-avatars">{researchers.slice(0, 4).map((person, index) => <span key={person.id} className={`avatar avatar-${index}`}>{initials(person.display_name)}</span>)}</div><div><strong>{researchers.length} members</strong><span>Advisor portal</span></div><Users size={16} /></div>
          <button className="side-action" onClick={() => setDarkMode((value) => !value)}>{darkMode ? <Sun size={17} /> : <Moon size={17} />}<span>{darkMode ? 'Light appearance' : 'Dark appearance'}</span></button>
          <button className="side-action" onClick={signOut}><LogOut size={17} /><span>Sign out</span></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={19} /></button>
          <div className="breadcrumb"><span>{settings.project_name}</span><span className="crumb-slash">/</span><strong>{view}</strong></div>
          <div className="topbar-actions">
            <button className="icon-button help-button" aria-label="Project goals" title="Project goals & settings" onClick={() => setShowGoals(true)}><SlidersHorizontal size={17} /></button>
            <div className="top-divider" />
            <button type="button" className="user-chip" onClick={() => setShowProfile(true)} title="Account & profile settings">
              <span className="avatar avatar-user">{initials(myProfile?.display_name)}</span>
              <div><strong>{myProfile?.display_name ?? currentUser?.email}</strong><span>{isAdmin ? 'Administrator' : 'Advisor'}</span></div>
            </button>
          </div>
        </header>

        <div className="page-content">
          {notice && <div className="notice"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
          {error && <div className="error-banner"><AlertTriangle size={17} /><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}

          {view === 'Overview' ? (
            <Overview
              findings={activeFindings} researchers={researchers} myProfile={myProfile}
              settings={settings} perResearcherTarget={perResearcherTarget} totalTarget={totalProjectTarget}
              completed={completedCount} completion={completion} duplicateDois={duplicateDois}
              onNew={() => openNew()} onView={() => setView('All findings')}
              onSelect={(finding) => setSelectedDetailId(finding.id)} onExport={exportData}
              onOpenGoals={() => setShowGoals(true)}
            />
          ) : view === 'All findings' ? (
            <div className="findings-page">
              <div className="page-heading"><div><div className="eyebrow">RESEARCH DATABASE</div><h1>All findings</h1><p>Review findings, notes, and references prepared for advisor feedback.</p></div><button className="primary-button" onClick={() => openNew()}><Plus size={17} /> Add finding</button></div>
              <div className="filter-toolbar">
                <label className="search-box"><Search size={17} /><input ref={searchInput} placeholder="Search findings, evidence, DOI…" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
                <FilterSelect value={selectedCategory} onChange={setSelectedCategory} label="Category" options={['All categories', ...categories]} />
                <FilterSelect value={selectedStatus} onChange={setSelectedStatus} label="Status" options={['All statuses', ...statuses]} />
                <FilterSelect value={selectedResearcher} onChange={setSelectedResearcher} label="Author" options={['All members', ...researchers.map((person) => person.id)]} labels={Object.fromEntries(researchers.map((person) => [person.id, person.display_name]))} />
                <FilterSelect value={sectionFilter} onChange={setSectionFilter} label="Manuscript section" options={['All sections', ...Array.from(new Set(activeFindings.map((item) => item.section || item.details.section || item.details.location).filter((value): value is string => Boolean(value))))]} />
                <details className="more-filters"><summary><Filter size={15} /> More filters</summary><div className="more-filter-menu">
                  <label>Severity<FilterSelect value={severityFilter} onChange={setSeverityFilter} label="Severity" options={['All severities', 'Critical', 'Major', 'Minor']} /></label>
                  <label>Publication year<FilterSelect value={yearFilter} onChange={setYearFilter} label="Year" options={['All years', ...Array.from(new Set(activeFindings.map((item) => item.details.year).filter(Boolean))).sort((a, b) => Number(b) - Number(a))]} /></label>
                  <label>Reference verification<FilterSelect value={verificationFilter} onChange={setVerificationFilter} label="Verification" options={['All verification', 'Verified', 'Awaiting verification']} /></label>
                </div></details>
              </div>
              <div className="results-meta"><span><strong>{filteredFindings.length}</strong> {filteredFindings.length === 1 ? 'finding' : 'findings'}{search ? ` matching “${search}”` : ''}</span><div className="meta-right"><button className="text-button" onClick={() => setShowMerged((value) => !value)}>{showMerged ? 'Hide preserved duplicates' : `Show preserved duplicates (${findings.filter((item) => item.merged_into).length})`}</button><span>{loading ? 'Updating…' : 'Sorted by last updated'}</span><button className="text-button" onClick={() => exportData('csv')}><ArrowDownToLine size={15} /> Export CSV</button></div></div>
              <div className="findings-list">{filteredFindings.map((finding) => <FindingCard key={finding.id} finding={finding} mergedTargetTitle={findings.find((item) => item.id === finding.merged_into)?.title} currentUserId={currentUserId ?? ''} onOpen={() => setSelectedDetailId(finding.id)} onEdit={() => openEdit(finding)} onClaim={() => void claimFinding(finding)} onStatus={(status) => void updateStatus(finding, status)} isAdmin={isAdmin} />)}
                {!filteredFindings.length && <div className="empty-state"><div className="empty-icon"><Search size={22} /></div><h3>No findings match your filters</h3><p>Try adjusting your search or add a new finding.</p><button className="primary-button" onClick={() => openNew()}><Plus size={16} /> Add a finding</button></div>}
              </div>
            </div>
          ) : view === 'Reference library' ? (
            <ReferenceLibraryPage
              references={manuscriptReferences}
              currentUserId={currentUserId ?? ''}
              isAdmin={isAdmin}
              onAdd={() => { setEditingRef(null); setShowRefForm(true) }}
              onEdit={(ref) => { setEditingRef(ref); setShowRefForm(true) }}
              onDelete={(ref) => void deleteLibraryReference(ref)}
              onOpenFile={(path, name) => void openStorageFile(path, name)}
              onCopy={(text, msg) => void copyText(text, msg)}
            />
          ) : view === 'Project files' ? (
            <ProjectFilesPage
              files={projectFiles}
              currentUserId={currentUserId ?? ''}
              isAdmin={isAdmin}
              onUpload={() => setShowFileForm(true)}
              onOpenFile={(path, name) => void openStorageFile(path, name)}
              onMarkLatest={(item) => void markLatestVersion(item)}
              onDelete={(item) => void deleteProjectFile(item)}
            />
          ) : (
            <ActivityPage findings={activeFindings} onSelect={(finding) => setSelectedDetailId(finding.id)} />
          )}
        </div>
      </main>

      {showForm && <FindingForm draft={draft} setDraft={setDraft} editing={editing} findings={activeFindings} manuscriptReferences={manuscriptReferences} saving={saving} error={error} onClose={() => setShowForm(false)} onSave={saveFinding} />}
      {showProfile && <ProfileModal profile={myProfile} email={currentUser?.email ?? ''} isAdmin={isAdmin} onClose={() => setShowProfile(false)} onSave={saveProfile} />}
      {showGoals && <ProjectGoalsModal settings={settings} isAdmin={isAdmin} onClose={() => setShowGoals(false)} onSave={saveWorkspaceSettings} />}
      {showRefForm && <ReferenceFormModal editing={editingRef} references={manuscriptReferences} onClose={() => setShowRefForm(false)} onSave={saveLibraryReference} />}
      {showFileForm && <ProjectFileFormModal onClose={() => setShowFileForm(false)} onSave={uploadProjectFile} />}
      {detail && <FindingDetail finding={detail} findings={activeFindings} history={history} comments={comments} currentUser={currentUser} isAdmin={isAdmin} commentText={commentText} setCommentText={setCommentText} commentLoading={commentLoading} onClose={() => setSelectedDetailId(null)} onComment={addComment} onEditComment={editComment} onDeleteComment={deleteComment} onClaim={() => void claimFinding(detail)} onEdit={() => { setSelectedDetailId(null); openEdit(detail) }} onStatus={(status) => void updateStatus(detail, status)} onMerge={(targetId) => void mergeFinding(detail, targetId)} />}
    </div>
  )
}

function ReferenceLibraryPage({ references, currentUserId, isAdmin, onAdd, onEdit, onDelete, onOpenFile, onCopy }: {
  references: LibraryReference[]; currentUserId: string; isAdmin: boolean
  onAdd: () => void; onEdit: (ref: LibraryReference) => void; onDelete: (ref: LibraryReference) => void
  onOpenFile: (path: string, name?: string) => void; onCopy: (text: string, msg: string) => void
}) {
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('All years')
  const [onlyWithPdf, setOnlyWithPdf] = useState(false)

  const years = useMemo(
    () => Array.from(new Set(references.map((item) => item.year ? String(item.year) : '').filter(Boolean))).sort((a, b) => Number(b) - Number(a)),
    [references],
  )

  const filtered = useMemo(() => references.filter((ref) => {
    const q = query.trim().toLowerCase()
    const hay = `${ref.title} ${ref.authors ?? ''} ${ref.journal ?? ''} ${ref.doi ?? ''} ${ref.summary ?? ''}`.toLowerCase()
    const yearMatch = year === 'All years' || String(ref.year ?? '') === year
    const pdfMatch = !onlyWithPdf || Boolean(ref.file_path)
    return (!q || hay.includes(q)) && yearMatch && pdfMatch
  }), [references, query, year, onlyWithPdf])

  const formatCitation = (ref: LibraryReference) => {
    const parts = [
      ref.authors ? `${ref.authors}` : '',
      ref.year ? `(${ref.year}).` : '',
      `${ref.title}.`,
      ref.journal ? `${ref.journal}.` : '',
      ref.doi ? `https://doi.org/${normalizeDoi(ref.doi)}` : '',
    ].filter(Boolean)
    return parts.join(' ')
  }

  return (
    <div className="library-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">REFERENCE LIBRARY</div>
          <h1>Reference library</h1>
          <p>Store papers, summaries, DOIs, and PDFs in one place to prevent duplicates and simplify citations.</p>
        </div>
        <button className="primary-button" onClick={onAdd}><Plus size={17} /> Add reference</button>
      </div>

      <div className="filter-toolbar">
        <label className="search-box">
          <Search size={17} />
          <input placeholder="Search title, authors, DOI, summary…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <FilterSelect value={year} onChange={setYear} label="Publication year" options={['All years', ...years]} />
        <button type="button" className={`secondary-button filter-pill ${onlyWithPdf ? 'active' : ''}`} onClick={() => setOnlyWithPdf((v) => !v)}>
          <FileText size={15} /> PDF attached
        </button>
      </div>

      <div className="results-meta">
        <span><strong>{filtered.length}</strong> {filtered.length === 1 ? 'reference' : 'references'}</span>
      </div>

      <div className="library-list">
        {filtered.map((ref) => {
          const cleanDoi = normalizeDoi(ref.doi)
          const canManage = ref.added_by === currentUserId || isAdmin
          return (
            <article className="panel ref-card" key={ref.id}>
              <div className="ref-card-head">
                <div className="ref-card-main">
                  <div className="ref-meta-line">
                    {ref.year && <span className="ref-year">{ref.year}</span>}
                    {ref.journal && <span className="ref-journal">{ref.journal}</span>}
                    {ref.researcher && <span className="ref-adder">Added by {ref.researcher.display_name}</span>}
                  </div>
                  <h3 className="ref-title">{ref.title}</h3>
                  {ref.authors && <p className="ref-authors">{ref.authors}</p>}
                </div>
                {canManage && (
                  <div className="ref-manage">
                    <button className="subtle-icon" title="Edit reference" aria-label="Edit reference" onClick={() => onEdit(ref)}><Pencil size={14} /></button>
                    <button className="subtle-icon danger-icon" title="Delete reference" aria-label="Delete reference" onClick={() => onDelete(ref)}><Trash2 size={14} /></button>
                  </div>
                )}
              </div>

              {ref.summary && (
                <div className="ref-summary">
                  <span>Summary</span>
                  <p>{ref.summary}</p>
                </div>
              )}

              <div className="ref-actions">
                {cleanDoi && (
                  <>
                    <a className="doi-link-chip" href={`https://doi.org/${cleanDoi}`} target="_blank" rel="noreferrer">
                      <span>DOI · {cleanDoi}</span>
                      <ExternalLink size={12} />
                    </a>
                    <button type="button" className="secondary-button ref-btn" onClick={() => onCopy(cleanDoi, 'DOI copied to clipboard.')}>
                      <Copy size={14} /> Copy DOI
                    </button>
                  </>
                )}
                <button type="button" className="secondary-button ref-btn" onClick={() => onCopy(formatCitation(ref), 'Citation copied to clipboard.')}>
                  <Copy size={14} /> Copy citation
                </button>
                {ref.file_path && (
                  <button type="button" className="primary-button ref-btn" onClick={() => onOpenFile(ref.file_path!, ref.file_name ?? undefined)}>
                    <FileText size={14} /> {ref.file_name ? `Open PDF (${formatFileSize(ref.file_size)})` : 'Open PDF'}
                  </button>
                )}
              </div>
            </article>
          )
        })}

        {!filtered.length && (
          <div className="empty-state">
            <div className="empty-icon"><BookMarked size={22} /></div>
            <h3>No references in library yet</h3>
            <p>Add papers with their DOI, summary, and PDF to keep all references organized without duplicates.</p>
            <button className="primary-button" onClick={onAdd}><Plus size={16} /> Add reference</button>
          </div>
        )}
      </div>
    </div>
  )
}

function ReferenceFormModal({ editing, references, onClose, onSave }: {
  editing: LibraryReference | null
  references: LibraryReference[]
  onClose: () => void
  onSave: (input: {
    id?: string; title: string; authors: string; year: string; journal: string; doi: string; summary: string
    file: File | null; removeFile: boolean; existingFilePath?: string | null; existingFileName?: string | null; existingFileSize?: number | null
  }) => Promise<string>
}) {
  const [title, setTitle] = useState(editing?.title ?? '')
  const [authors, setAuthors] = useState(editing?.authors ?? '')
  const [year, setYear] = useState(editing?.year ? String(editing.year) : '')
  const [journal, setJournal] = useState(editing?.journal ?? '')
  const [doi, setDoi] = useState(editing?.doi ?? '')
  const [summary, setSummary] = useState(editing?.summary ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [removeFile, setRemoveFile] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const cleanDoi = normalizeDoi(doi)
  const duplicateRef = useMemo(
    () => (cleanDoi ? references.find((item) => item.id !== editing?.id && normalizeDoi(item.doi) === cleanDoi) : undefined),
    [cleanDoi, references, editing?.id],
  )
  const similarTitle = useMemo(() => {
    const q = title.trim().toLowerCase()
    if (q.length < 6) return undefined
    return references.find((item) => item.id !== editing?.id && (item.title.toLowerCase().includes(q) || q.includes(item.title.toLowerCase())))
  }, [title, references, editing?.id])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim() || duplicateRef) return
    setFormError('')
    setSaving(true)
    const err = await onSave({
      id: editing?.id,
      title,
      authors,
      year,
      journal,
      doi,
      summary,
      file,
      removeFile,
      existingFilePath: editing?.file_path,
      existingFileName: editing?.file_name,
      existingFileSize: editing?.file_size,
    })
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="ref-form-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">REFERENCE LIBRARY</div>
            <h2 id="ref-form-title">{editing ? 'Edit reference' : 'Add reference to library'}</h2>
            <p>Add paper details, a concise summary, DOI, and optional PDF file.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <label className="form-label">Paper title<input required value={title} placeholder="Full title of the scientific paper" onChange={(event) => setTitle(event.target.value)} /></label>
          <div className="form-row-2">
            <label className="form-label">Authors<input value={authors} placeholder="e.g. Mowlaei et al." onChange={(event) => setAuthors(event.target.value)} /></label>
            <label className="form-label">Publication year<input type="number" min={1800} max={2100} value={year} placeholder="e.g. 2024" onChange={(event) => setYear(event.target.value)} /></label>
          </div>
          <div className="form-row-2">
            <label className="form-label">Journal / Conference<input value={journal} placeholder="e.g. Cement and Concrete Composites" onChange={(event) => setJournal(event.target.value)} /></label>
            <label className="form-label">DOI<input value={doi} placeholder="10.xxxx/xxxxx" onChange={(event) => setDoi(event.target.value)} /></label>
          </div>
          {duplicateRef && (
            <div className="duplicate-warning">
              <AlertTriangle size={16} />
              <span>Duplicate DOI detected: “{duplicateRef.title}” is already in the library.</span>
            </div>
          )}
          {!duplicateRef && similarTitle && (
            <div className="reference-note">
              <Sparkles size={16} />
              <span>Similar paper already in library: “{similarTitle.title}”. Check before adding a duplicate.</span>
            </div>
          )}
          <label className="form-label">Summary<textarea rows={4} value={summary} placeholder="Key methods, main results, and why this paper matters to this study…" onChange={(event) => setSummary(event.target.value)} /></label>
          <label className="form-label">
            Paper file (PDF / document, max 50 MB)
            <div className="file-upload-box">
              <Paperclip size={16} />
              <input type="file" accept=".pdf,.doc,.docx,.txt,.rtf" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setRemoveFile(false) }} />
            </div>
            {file && <small className="file-selected-note">{file.name} ({formatFileSize(file.size)})</small>}
            {!file && editing?.file_name && !removeFile && (
              <div className="existing-file-row">
                <span>Current file: {editing.file_name}</span>
                <button type="button" className="text-button" onClick={() => setRemoveFile(true)}>Remove file</button>
              </div>
            )}
          </label>
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><ShieldCheck size={15} /> Protected against duplicate DOIs</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving || Boolean(duplicateRef)}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save reference'}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ProjectFilesPage({ files, currentUserId, isAdmin, onUpload, onOpenFile, onMarkLatest, onDelete }: {
  files: ProjectFile[]; currentUserId: string; isAdmin: boolean
  onUpload: () => void; onOpenFile: (path: string, name?: string) => void
  onMarkLatest: (item: ProjectFile) => void; onDelete: (item: ProjectFile) => void
}) {
  const [categoryFilter, setCategoryFilter] = useState<'All files' | ProjectFileCategory>('All files')
  const [query, setQuery] = useState('')

  const latestManuscript = useMemo(() => {
    const manuscripts = files.filter((item) => item.category === 'Manuscript Version')
    return manuscripts.find((item) => item.is_latest) ?? manuscripts[0] ?? null
  }, [files])

  const filtered = useMemo(() => files.filter((item) => {
    const q = query.trim().toLowerCase()
    const hay = `${item.title} ${item.version_label ?? ''} ${item.description ?? ''} ${item.file_name}`.toLowerCase()
    const catMatch = categoryFilter === 'All files' || item.category === categoryFilter
    return catMatch && (!q || hay.includes(q))
  }), [files, categoryFilter, query])

  return (
    <div className="files-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MANUSCRIPT VERSIONS & SUPPLEMENTARY FILES</div>
          <h1>Project files</h1>
          <p>Keep manuscript versions, supplementary files, and explanatory notes organized for advisor review.</p>
        </div>
        <button className="primary-button" onClick={onUpload}><Upload size={16} /> Upload file</button>
      </div>

      {latestManuscript && (
        <section className="panel latest-manuscript-card">
          <div className="latest-badge"><Star size={14} /> Latest manuscript version</div>
          <div className="latest-row">
            <div>
              <h2>
                {latestManuscript.title}
                {latestManuscript.version_label && <span className="version-pill">{latestManuscript.version_label}</span>}
              </h2>
              {latestManuscript.description && <p>{latestManuscript.description}</p>}
              <small>
                {latestManuscript.file_name}
                {latestManuscript.file_size ? ` · ${formatFileSize(latestManuscript.file_size)}` : ''}
                {latestManuscript.uploader ? ` · Uploaded by ${latestManuscript.uploader.display_name}` : ''}
                {` · ${timeAgo(latestManuscript.created_at)}`}
              </small>
            </div>
            <button className="primary-button" onClick={() => onOpenFile(latestManuscript.file_path, latestManuscript.file_name)}>
              <ArrowDownToLine size={16} /> Download latest
            </button>
          </div>
        </section>
      )}

      <div className="quick-file-tabs">
        {(['All files', ...projectFileCategories] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            className={`secondary-button filter-pill ${categoryFilter === tab ? 'active' : ''}`}
            onClick={() => setCategoryFilter(tab)}
          >
            {tab}
          </button>
        ))}
      </div>

      <div className="filter-toolbar">
        <label className="search-box">
          <Search size={17} />
          <input placeholder="Search files, versions, notes…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
      </div>

      <div className="results-meta">
        <span><strong>{filtered.length}</strong> {filtered.length === 1 ? 'file' : 'files'}</span>
      </div>

      <div className="files-list">
        {filtered.map((item) => {
          const canManage = item.uploaded_by === currentUserId || isAdmin
          const isLatest = latestManuscript?.id === item.id
          return (
            <article className="panel file-card" key={item.id}>
              <div className="file-card-icon"><FileText size={20} /></div>
              <div className="file-card-body">
                <div className="file-card-tags">
                  <span className="file-cat-pill">{item.category}</span>
                  {item.version_label && <span className="version-pill">{item.version_label}</span>}
                  {isLatest && <span className="latest-pill"><Star size={11} /> Latest</span>}
                </div>
                <h3 className="file-title">{item.title}</h3>
                {item.description && <p className="file-desc">{item.description}</p>}
                <small className="file-meta">
                  {item.file_name}
                  {item.file_size ? ` · ${formatFileSize(item.file_size)}` : ''}
                  {item.uploader ? ` · ${item.uploader.display_name}` : ''}
                  {` · ${timeAgo(item.created_at)}`}
                </small>
              </div>
              <div className="file-card-actions">
                <button className="primary-button ref-btn" onClick={() => onOpenFile(item.file_path, item.file_name)}>
                  <ArrowDownToLine size={14} /> Download
                </button>
                {item.category === 'Manuscript Version' && !isLatest && canManage && (
                  <button className="secondary-button ref-btn" onClick={() => onMarkLatest(item)}>
                    <Star size={14} /> Set as latest
                  </button>
                )}
                {canManage && (
                  <button className="subtle-icon danger-icon" title="Delete file" aria-label="Delete file" onClick={() => onDelete(item)}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </article>
          )
        })}

        {!filtered.length && (
          <div className="empty-state">
            <div className="empty-icon"><FolderOpen size={22} /></div>
            <h3>No project files yet</h3>
            <p>Upload manuscript versions, supplementary files, or explanatory documents for advisor review.</p>
            <button className="primary-button" onClick={onUpload}><Upload size={16} /> Upload file</button>
          </div>
        )}
      </div>
    </div>
  )
}

function ProjectFileFormModal({ onClose, onSave }: {
  onClose: () => void
  onSave: (input: { title: string; category: ProjectFileCategory; version_label: string; description: string; is_latest: boolean; file: File }) => Promise<string>
}) {
  const [category, setCategory] = useState<ProjectFileCategory>('Manuscript Version')
  const [title, setTitle] = useState('')
  const [versionLabel, setVersionLabel] = useState('')
  const [description, setDescription] = useState('')
  const [isLatest, setIsLatest] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      setFormError('Please enter a file title.')
      return
    }
    if (!file) {
      setFormError('Please select a file to upload.')
      return
    }
    setFormError('')
    setSaving(true)
    const err = await onSave({ title, category, version_label: versionLabel, description, is_latest: isLatest, file })
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="file-form-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">PROJECT FILES</div>
            <h2 id="file-form-title">Upload project file</h2>
            <p>Upload a manuscript version, supplementary file, or explanatory document.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <div className="form-row-2">
            <label className="form-label">
              File type
              <select value={category} onChange={(event) => setCategory(event.target.value as ProjectFileCategory)}>
                {projectFileCategories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="form-label">
              Version label (optional)
              <input value={versionLabel} placeholder="e.g. v2.1" onChange={(event) => setVersionLabel(event.target.value)} />
            </label>
          </div>
          <label className="form-label">Title<input required value={title} placeholder="e.g. Revised Manuscript Draft — Section 3 Updated" onChange={(event) => setTitle(event.target.value)} /></label>
          <label className="form-label">Description / What changed<textarea rows={3} value={description} placeholder="Brief note about this version or supplementary file…" onChange={(event) => setDescription(event.target.value)} /></label>
          {category === 'Manuscript Version' && (
            <label className="checkbox-row">
              <input type="checkbox" checked={isLatest} onChange={(event) => setIsLatest(event.target.checked)} />
              <span>Mark as latest manuscript version</span>
            </label>
          )}
          <label className="form-label">
            Select file (max 50 MB)
            <div className="file-upload-box">
              <Upload size={16} />
              <input type="file" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </div>
            {file && <small className="file-selected-note">{file.name} ({formatFileSize(file.size)})</small>}
          </label>
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><ShieldCheck size={15} /> Private to authorized portal members</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Uploading…' : 'Upload file'}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ProfileModal({ profile, email, isAdmin, onClose, onSave }: {
  profile?: Researcher; email: string; isAdmin: boolean; onClose: () => void; onSave: (displayName: string, newPassword: string) => Promise<string>
}) {
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError('')
    if (!displayName.trim()) {
      setFormError('Display name cannot be empty.')
      return
    }
    if (newPassword && newPassword.length < 8) {
      setFormError('Password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setFormError('Passwords do not match.')
      return
    }
    setSaving(true)
    const err = await onSave(displayName, newPassword)
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">ACCOUNT SETTINGS</div>
            <h2 id="profile-title">Your profile</h2>
            <p>Update your personal display name or account password.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <div className="profile-header">
            <span className="avatar avatar-user">{initials(displayName || profile?.display_name)}</span>
            <div>
              <strong>{displayName || profile?.display_name || email}</strong>
              <small>{isAdmin ? 'Administrator' : 'Advisor'}</small>
            </div>
          </div>
          <label className="form-label">Email address<input type="email" value={email} disabled /></label>
          <label className="form-label">Display name<input type="text" required value={displayName} placeholder="Your full name" onChange={(event) => setDisplayName(event.target.value)} /></label>
          <div className="form-divider"><span>CHANGE PASSWORD (OPTIONAL)</span></div>
          <label className="form-label">New password<input type="password" value={newPassword} minLength={8} placeholder="Leave blank to keep current password" autoComplete="new-password" onChange={(event) => setNewPassword(event.target.value)} /></label>
          <label className="form-label">Confirm new password<input type="password" value={confirmPassword} minLength={8} placeholder="Repeat new password" autoComplete="new-password" onChange={(event) => setConfirmPassword(event.target.value)} /></label>
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><User size={15} /> Visible in this research portal</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ProjectGoalsModal({ settings, isAdmin, onClose, onSave }: {
  settings: WorkspaceSettings; isAdmin: boolean; onClose: () => void; onSave: (next: WorkspaceSettings) => Promise<string>
}) {
  const [draft, setDraft] = useState<WorkspaceSettings>(settings)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const perPerson = categories.reduce((sum, category) => sum + Math.max(0, Number(draft.targets[category]) || 0), 0)
  const total = perPerson * Math.max(1, Number(draft.researcher_count) || 1)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isAdmin) return
    setFormError('')
    setSaving(true)
    const err = await onSave(draft)
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal goals-modal" role="dialog" aria-modal="true" aria-labelledby="goals-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">PROJECT GOALS</div>
            <h2 id="goals-title">Project goals & targets</h2>
            <p>Configure project details and planned targets for each category.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <label className="form-label">Project name<input type="text" required disabled={!isAdmin} value={draft.project_name} onChange={(event) => setDraft({ ...draft, project_name: event.target.value })} /></label>
          <label className="form-label">Project subtitle<input type="text" disabled={!isAdmin} value={draft.project_subtitle} onChange={(event) => setDraft({ ...draft, project_subtitle: event.target.value })} /></label>
          <label className="form-label">Target multiplier<input type="number" min={1} max={50} required disabled={!isAdmin} value={draft.researcher_count} onChange={(event) => setDraft({ ...draft, researcher_count: Math.max(1, Number(event.target.value) || 1) })} /></label>
          <div className="form-divider"><span>CATEGORY TARGETS</span></div>
          {categories.map((category) => (
            <label className="form-label" key={category}>
              {category}
              <input
                type="number"
                min={0}
                max={200}
                disabled={!isAdmin}
                value={draft.targets[category]}
                onChange={(event) => setDraft({
                  ...draft,
                  targets: { ...draft.targets, [category]: Math.max(0, Number(event.target.value) || 0) },
                })}
              />
            </label>
          ))}
          <div className="settings-summary">
            <div><span>Base target</span><strong>{perPerson}</strong></div>
            <div><span>Total project target</span><strong>{total}</strong></div>
          </div>
          {!isAdmin && <div className="reference-note"><ShieldCheck size={16} /><span>Only administrators can modify project goals.</span></div>}
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><ShieldCheck size={15} /> Applies to all dashboard progress charts</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Close</button>
              {isAdmin && <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save goals'}</button>}
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function SetupScreen() {
  return <div className="setup-screen"><div className="setup-card"><div className="brand-mark"><FlaskConical size={22} /></div><div className="eyebrow">PAPERTRAIL · RESEARCH PORTAL</div><h1>Connect your workspace</h1><p>To securely load accounts and research records, configure your Supabase project connection.</p><ol><li>Create a Supabase project and run <code>supabase/migrations/20261128000000_initial_schema.sql</code>.</li><li>Copy <code>.env.example</code> to <code>.env.local</code> and enter your project URL and anon key.</li><li>Restart the development server.</li></ol><div className="setup-note"><ShieldCheck size={18} /><span>Database credentials and service-role keys are never included in the frontend.</span></div></div></div>
}

function AuthScreen({ signUp, setSignUp, onSubmit, error }: { signUp: boolean; setSignUp: (value: boolean) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; error: string }) {
  return <div className="auth-screen"><section className="auth-story"><div className="brand-lockup"><div className="brand-mark"><FlaskConical size={20} /></div><div><strong>Papertrail</strong><span>RESEARCH PORTAL</span></div></div><div className="story-content"><div className="eyebrow">RESEARCH & ADVISOR PORTAL</div><h1>Structured research,<br />clear feedback.</h1><p>A dedicated space to organize findings, references, and manuscript revisions for advisor review.</p><div className="story-points"><div><span className="story-icon"><Sparkles size={17} /></span><div><strong>Organized findings & sources</strong><small>Keep every note, DOI, and supplementary file in one place.</small></div></div><div><span className="story-icon"><Activity size={17} /></span><div><strong>Clear revision tracking</strong><small>Follow every suggestion from initial note to completed revision.</small></div></div></div></div><div className="story-footer">Built for clear academic communication.</div></section><section className="auth-panel"><div className="auth-card"><div className="eyebrow">{signUp ? 'CREATE ACCOUNT' : 'WELCOME BACK'}</div><h2>{signUp ? 'Create your account' : 'Sign in to Papertrail'}</h2><p>{signUp ? 'Create an account to access the research portal.' : 'Sign in to review findings and manuscript progress.'}</p><form onSubmit={onSubmit}>{signUp && <label>Your name<input name="name" type="text" placeholder="e.g. Alex Morgan" autoComplete="name" required /></label>}<label>Email address<input name="email" type="email" placeholder="you@university.edu" autoComplete="email" required /></label><label>Password<input name="password" type="password" placeholder="At least 8 characters" minLength={8} autoComplete={signUp ? 'new-password' : 'current-password'} required /></label>{error && <div className="auth-error"><AlertTriangle size={15} />{error}</div>}<button className="primary-button auth-submit" type="submit">{signUp ? 'Create account' : 'Sign in'}<ArrowRight size={16} /></button></form><div className="auth-toggle">{signUp ? 'Already have an account?' : 'Need an account?'} <button onClick={() => setSignUp(!signUp)}>{signUp ? 'Sign in' : 'Create your account'}</button></div><div className="auth-security"><ShieldCheck size={15} />Only authorized members can access this research portal.</div></div></section></div>
}

function Overview({ findings, researchers, myProfile, settings, perResearcherTarget, totalTarget, completed, completion, duplicateDois, onNew, onView, onSelect, onExport, onOpenGoals }: {
  findings: Finding[]; researchers: Researcher[]; myProfile?: Researcher; settings: WorkspaceSettings; perResearcherTarget: number; totalTarget: number; completed: number; completion: number; duplicateDois: number
  onNew: () => void; onView: () => void; onSelect: (finding: Finding) => void; onExport: (format: 'csv' | 'json' | 'report') => void; onOpenGoals: () => void
}) {
  const pending = findings.filter((finding) => !['Completed', 'Accepted', 'Rejected'].includes(finding.status)).length
  const myCount = findings.filter((finding) => finding.author_id === myProfile?.id).length
  const safePerTarget = Math.max(1, perResearcherTarget)
  const progress = (researcher: Researcher) => {
    const count = findings.filter((finding) => finding.author_id === researcher.id).length
    return { count, target: perResearcherTarget, pct: Math.min(100, Math.round((count / safePerTarget) * 100)) }
  }
  const recent = findings.slice(0, 5)
  return <div className="overview-page">
    <div className="welcome-row"><div><div className="eyebrow">{todayLabel}</div><h1>Good morning{myProfile?.display_name ? `, ${myProfile.display_name.split(' ')[0]}` : ''} <span>✦</span></h1><p>Track manuscript revisions and share structured updates with your advisors.</p></div><div className="heading-actions"><button className="secondary-button" onClick={() => onExport('report')}><ArrowDownToLine size={16} /> Final report</button><button className="primary-button" onClick={onNew}><Plus size={17} /> Add finding</button></div></div>
    <section className="overview-banner"><div className="banner-orbit orbit-one" /><div className="banner-orbit orbit-two" /><div className="banner-content"><div className="banner-kicker"><span className="banner-icon"><FlaskConical size={18} /></span> MANUSCRIPT REVISION</div><h2>Small discoveries. Stronger science.</h2><p>A structured space to share progress, findings, and manuscript revisions with your advisors.</p><button className="banner-link" onClick={onView}>Explore all findings <ArrowRight size={16} /></button></div><div className="banner-art"><div className="art-ring"><div className="art-center"><BookOpen size={29} /></div><span className="orbit-dot dot-a"><Sparkles size={16} /></span><span className="orbit-dot dot-b"><FlaskConical size={16} /></span><span className="orbit-dot dot-c"><Layers3 size={15} /></span></div></div></section>
    <div className="metric-grid">
      <MetricCard icon={Layers3} label="Total findings" value={findings.length} note="Across all categories" tone="blue" />
      <MetricCard icon={Check} label="Completed tasks" value={completed} note={`${findings.length ? Math.round(completed / findings.length * 100) : 0}% of submitted findings`} tone="green" />
      <MetricCard icon={Clock3} label="In progress" value={pending} note="Active and awaiting review" tone="amber" />
      <MetricCard icon={Users} label="Your submissions" value={myCount} note="Findings submitted by you" tone="purple" />
    </div>
    <div className="dashboard-grid">
      <section className="panel progress-panel"><div className="panel-heading"><div><h3>Research progress</h3><p>Progress toward the {perResearcherTarget}-item target</p></div><button className="subtle-icon" onClick={onOpenGoals} title="Configure project goals"><CircleHelp size={17} /></button></div><div className="progress-list">{researchers.map((researcher, index) => {
        const stats = progress(researcher)
        return <div className="researcher-progress" key={researcher.id}><span className={`avatar avatar-${index}`}>{initials(researcher.display_name)}</span><div className="researcher-info"><div className="researcher-line"><strong>{researcher.display_name}</strong><span>{stats.count} <i>/ {stats.target}</i></span></div><div className="progress-track"><span style={{ width: `${stats.pct}%` }} /></div></div><b className="progress-pct">{stats.pct}%</b></div>
      })}{!researchers.length && <div className="soft-empty">Members will appear here once they join.</div>}</div><div className="category-targets">{categories.map((category) => {
        const Icon = categoryIcon(category)
        const catTarget = (settings.targets[category] ?? contributionTargets[category]) * settings.researcher_count
        return <div key={category}><span><Icon size={14} />{category}</span><strong>{findings.filter((finding) => finding.category === category).length}<i> / {catTarget}</i></strong></div>
      })}</div></section>
      <section className="panel completion-panel"><div className="panel-heading"><div><h3>Project completion</h3><p>Completed items toward {totalTarget} planned targets</p></div><button className="link-button" onClick={onOpenGoals}>Edit goals</button></div><div className="donut-wrap"><div className="donut" style={{ background: `conic-gradient(#4c80e6 ${completion * 3.6}deg, #edf1f8 ${completion * 3.6}deg)` }}><div><strong>{completion}%</strong><span>complete</span></div></div></div><div className="completion-legend"><span><i className="legend-blue" /> Completed / accepted <b>{completed}</b></span><span><i className="legend-gray" /> Remaining targets <b>{Math.max(0, totalTarget - completed)}</b></span></div><div className="duplicate-alert"><span className="alert-count">{duplicateDois}</span><div><strong>{duplicateDois ? 'Potential DOI duplicates' : 'No duplicate DOIs found'}</strong><small>{duplicateDois ? 'Review matching references before merging.' : 'Reference list is looking clear.'}</small></div><AlertTriangle size={17} /></div></section>
    </div>
    <div className="lower-grid"><section className="panel recent-panel"><div className="panel-heading"><div><h3>Recent activity</h3><p>Latest research updates</p></div><button className="link-button" onClick={onView}>View all <ArrowRight size={15} /></button></div><div className="recent-list">{recent.map((finding) => <button className="recent-item" key={finding.id} onClick={() => onSelect(finding)}><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span><span className="recent-copy"><strong>{finding.title || 'Untitled draft'}</strong><small><b>{finding.researcher?.display_name ?? 'Member'}</b> · {finding.category}</small></span><span className={`status-pill status-${finding.status.toLowerCase().replaceAll(' ', '-')}`}>{finding.status}</span><span className="recent-time">{timeAgo(finding.updated_at)}</span></button>)}
        {!recent.length && <div className="recent-empty"><span className="empty-icon"><Sparkles size={20} /></span><div><strong>Start documenting your review</strong><p>Add the first finding so it is ready for advisor review.</p><button className="text-button" onClick={onNew}>Add your first finding <ArrowRight size={14} /></button></div></div>}
      </div></section><section className="panel quick-panel"><div className="panel-heading"><div><h3>Quick actions</h3><p>Keep your review moving</p></div></div><button className="quick-action" onClick={onNew}><span className="quick-icon quick-blue"><FilePlus2 size={18} /></span><span><strong>Add a finding</strong><small>Capture a new insight</small></span><ArrowRight size={16} /></button><button className="quick-action" onClick={onView}><span className="quick-icon quick-lilac"><Search size={18} /></span><span><strong>Explore database</strong><small>Search recorded findings</small></span><ArrowRight size={16} /></button><button className="quick-action" onClick={() => onExport('json')}><span className="quick-icon quick-green"><ArrowDownToLine size={18} /></span><span><strong>Export workspace</strong><small>Download data as JSON</small></span><ArrowRight size={16} /></button><div className="you-added"><div className="you-added-art"><MessageSquare size={18} /></div><span><strong>Every detail matters.</strong><small>You've recorded {myCount} {myCount === 1 ? 'finding' : 'findings'} so far.</small></span></div></section></div>
    <footer className="page-footer"><span>Papertrail research portal</span><span>Made for better science <span className="footer-spark">✦</span></span></footer>
  </div>
}

function MetricCard({ icon: Icon, label, value, note, tone }: { icon: typeof LayoutDashboard; label: string; value: number; note: string; tone: string }) {
  return <div className="metric-card"><div className={`metric-icon metric-${tone}`}><Icon size={18} /></div><span className="metric-label">{label}</span><strong className="metric-value">{value.toLocaleString()}</strong><span className="metric-note">{note}</span><span className={`metric-spark spark-${tone}`}><i /><i /><i /><i /><i /><i /><i /></span></div>
}

function FilterSelect({ value, onChange, label, options, labels = {} }: { value: string; onChange: (value: string) => void; label: string; options: string[]; labels?: Record<string, string> }) {
  return <label className="filter-select"><span className="sr-only">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option value={option} key={option}>{labels[option] ?? option}</option>)}</select><ChevronDown size={14} /></label>
}

function CategorySymbol({ category }: { category: Category }) {
  return createElement(categoryIcon(category), { size: 15 })
}

function FindingCard({ finding, mergedTargetTitle, currentUserId, onOpen, onEdit, onClaim, onStatus, isAdmin }: {
  finding: Finding; mergedTargetTitle?: string; currentUserId: string; onOpen: () => void; onEdit: () => void; onClaim: () => void; onStatus: (status: Status) => void; isAdmin: boolean
}) {
  const canEdit = finding.author_id === currentUserId || finding.claimed_by === currentUserId || isAdmin
  const isReference = finding.category === 'New Scientific References'
  const doi = normalizeDoi(finding.details.doi)
  return <article className={`finding-card ${finding.merged_into ? 'finding-merged' : ''}`}>
    <div className="finding-card-main"><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span><div className="finding-main-copy"><div className="finding-kicker">{finding.category}<span>·</span><span>{finding.section || finding.details.location || 'Section not specified'}</span></div><button className="finding-title" onClick={onOpen}>{finding.title || 'Untitled draft'}</button><p className="finding-description">{finding.details.description || finding.details.relevance || finding.details.findings || 'No description added yet.'}</p><div className="finding-tags">{finding.merged_into && <span className="doi-tag">Preserved duplicate{mergedTargetTitle ? ` · linked to ${mergedTargetTitle}` : ''}</span>}{finding.details.severity && <span className={`severity severity-${finding.details.severity.toLowerCase()}`}>{finding.details.severity} severity</span>}{isReference && <span className={`verification ${finding.details.verification === 'Verified' ? 'verified' : ''}`}><i />{finding.details.verification || 'Awaiting verification'}</span>}{doi && <span className="doi-tag">DOI · {doi}</span>}</div></div></div>
    <div className="finding-card-side"><div className="author-line"><span className="avatar avatar-small">{initials(finding.researcher?.display_name)}</span><span>{finding.researcher?.display_name ?? 'Member'}</span></div>{finding.merged_into ? <span className="claim-chip">Original details and discussion retained</span> : finding.claimant ? <button className="claim-chip claimed" disabled={finding.claimed_by !== currentUserId} onClick={onClaim} title={finding.claimed_by === currentUserId ? 'Release claim' : `Assigned to ${finding.claimant.display_name}`}><span className="claim-dot" />{finding.claimed_by === currentUserId ? 'You’re working on it' : `In progress · ${finding.claimant.display_name.split(' ')[0]}`}</button> : <button className="claim-button" onClick={onClaim}><span className="claim-dot" />Claim this item</button>}<div className="status-control"><select aria-label="Update status" disabled={!canEdit || Boolean(finding.merged_into)} value={finding.status} onChange={(event) => onStatus(event.target.value as Status)}>{statuses.map((status) => <option key={status}>{status}</option>)}</select><ChevronDown size={13} /></div><div className="card-bottom"><span className="updated-time">Updated {timeAgo(finding.updated_at)}</span><div className="card-actions"><button className="subtle-icon" title="Open discussion" onClick={onOpen}><MessageSquare size={15} /></button>{canEdit && !finding.merged_into && <button className="subtle-icon" title="Edit finding" onClick={onEdit}><Pencil size={14} /></button>}{isAdmin && !finding.merged_into && <button className="subtle-icon" title="Preserve and merge duplicate" onClick={onOpen}><Layers3 size={15} /></button>}</div></div></div>
  </article>
}

function FindingForm({ draft, setDraft, editing, findings, manuscriptReferences, saving, error, onClose, onSave }: {
  draft: FindingDraft; setDraft: (draft: FindingDraft) => void; editing: Finding | null; findings: Finding[]; manuscriptReferences: ManuscriptReference[]; saving: boolean; error: string; onClose: () => void; onSave: (event: FormEvent) => void
}) {
  const titleMeta = titleField(draft.category)
  const similar = findings.filter((finding) => {
    if (finding.id === editing?.id || finding.category !== draft.category) return false
    const title = draft.title.trim().toLowerCase()
    const doi = normalizeDoi(draft.details.doi)
    const existingDoi = normalizeDoi(finding.details.doi)
    return (title.length > 3 && (finding.title.toLowerCase().includes(title) || title.includes(finding.title.toLowerCase()))) || Boolean(doi && existingDoi && doi === existingDoi)
  }).slice(0, 3)
  const matchingManuscriptReference = manuscriptReferences.find((reference) => normalizeDoi(reference.doi) && normalizeDoi(reference.doi) === normalizeDoi(draft.details.doi))
  const setField = (key: string, value: string) => setDraft({ ...draft, details: { ...draft.details, [key]: value } })
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="form-title"><div className="modal-header"><div><div className="eyebrow">{editing ? 'UPDATE RECORD' : 'NEW RESEARCH NOTE'}</div><h2 id="form-title">{editing ? 'Edit finding' : 'Add a finding'}</h2><p>Drafts can be saved before every field is complete.</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><form onSubmit={onSave} className="finding-form">
    <label className="form-label">Category<select required value={draft.category} disabled={Boolean(editing)} onChange={(event) => setDraft(initialDraft(event.target.value as Category))}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
    <div className="form-divider"><span>YOUR FINDING</span></div>
    <label className="form-label">{titleMeta.label}<input required value={draft.title} placeholder="Give your finding a clear, specific title" onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
    {categoryFields[draft.category].map((field) => <label className="form-label" key={field.key}>{field.label}{field.key === 'problem_type' ? <select value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)}><option value="">Select a type</option>{['Scientific', 'Methodological', 'Statistical', 'Analytical', 'Structural', 'Writing'].map((value) => <option key={value}>{value}</option>)}</select> : field.key === 'severity' ? <select value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)}><option value="">Select severity</option>{['Critical', 'Major', 'Minor'].map((value) => <option key={value}>{value}</option>)}</select> : field.key === 'existing_data' || field.key === 'verification' ? <select value={draft.details[field.key] ?? (field.key === 'verification' ? 'Awaiting verification' : '')} onChange={(event) => setField(field.key, event.target.value)}><option value="">Select an option</option>{(field.key === 'verification' ? ['Awaiting verification', 'Verified'] : ['Yes', 'No', 'Partly']).map((value) => <option key={value}>{value}</option>)}</select> : field.key === 'year' ? <input type="number" min="1800" max="2100" placeholder="e.g. 2024" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} /> : field.key === 'doi' ? <input type="text" placeholder="10.xxxx/xxxxx" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} /> : field.key === 'url' ? <input type="url" placeholder="https://doi.org/10.xxxx/xxxxx" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} /> : <textarea required={field.required} rows={field.key === 'description' || field.key === 'relevance' ? 3 : 2} placeholder="Add details when you have them…" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} />}</label>)}
    {draft.category === 'New Scientific References' && <div className="reference-note"><ShieldCheck size={17} /><span>References are not automatically verified. Add a DOI or publisher URL and mark the status only after checking the source.</span></div>}
    {draft.category === 'New Scientific References' && draft.details.doi?.trim() && findings.some((finding) => finding.id !== editing?.id && finding.category === 'New Scientific References' && normalizeDoi(finding.details.doi) === normalizeDoi(draft.details.doi)) && <div className="duplicate-warning"><AlertTriangle size={16} /><span>This DOI appears in another submission. Review it before adding; duplicate records are preserved for review.</span></div>}
    {draft.category === 'New Scientific References' && matchingManuscriptReference && <div className="duplicate-warning"><AlertTriangle size={16} /><span>This DOI is already in the reference library: “{matchingManuscriptReference.title}”. Choose a different paper.</span></div>}
    {similar.length > 0 && <div className="similar-panel"><div><Sparkles size={15} /> Similar findings</div>{similar.map((finding) => <div className="similar-item" key={finding.id}><strong>{finding.title}</strong><span>by {finding.researcher?.display_name ?? 'a member'} · {finding.status}</span></div>)}</div>}
    <label className="form-label">Status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Status })}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
    {error && <div className="auth-error"><AlertTriangle size={15} />{error}</div>}
    <div className="form-footer"><span><ShieldCheck size={15} /> Visible to advisors in this portal</span><div><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={saving || Boolean(matchingManuscriptReference)}>{saving ? 'Saving…' : matchingManuscriptReference ? 'Already in reference list' : editing ? 'Save changes' : 'Save finding'} {!saving && !matchingManuscriptReference && <ArrowRight size={15} />}</button></div></div>
  </form></section></div>
}

function FindingDetail({ finding, findings, history, comments, currentUser, isAdmin, commentText, setCommentText, commentLoading, onClose, onComment, onEditComment, onDeleteComment, onClaim, onEdit, onStatus, onMerge }: {
  finding: Finding; findings: Finding[]; history: FindingHistory[]; comments: WorkspaceComment[]; currentUser?: { id: string }; isAdmin: boolean; commentText: string; setCommentText: (value: string) => void; commentLoading: boolean; onClose: () => void; onComment: (event: FormEvent) => void; onEditComment: (commentId: string, body: string) => Promise<boolean>; onDeleteComment: (commentId: string) => Promise<void>; onClaim: () => void; onEdit: () => void; onStatus: (status: Status) => void; onMerge: (targetId: string) => void
}) {
  const canEdit = finding.author_id === currentUser?.id || finding.claimed_by === currentUser?.id || isAdmin
  const [mergeTarget, setMergeTarget] = useState('')
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingCommentBody, setEditingCommentBody] = useState('')
  const [savingCommentEdit, setSavingCommentEdit] = useState(false)
  const mergeOptions = findings.filter((item) => item.id !== finding.id)

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!editingCommentBody.trim()) return
    setSavingCommentEdit(true)
    const ok = await onEditComment(commentId, editingCommentBody)
    setSavingCommentEdit(false)
    if (ok) {
      setEditingCommentId(null)
      setEditingCommentBody('')
    }
  }

  return <div className="modal-backdrop detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><aside className="detail-panel" role="dialog" aria-modal="true" aria-labelledby="detail-title"><div className="detail-top"><button className="back-button" onClick={onClose}>← <span>Back to findings</span></button><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div><div className="detail-scroll"><div className="detail-category"><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span>{finding.category}{finding.merged_into && <span className="status-pill status-rejected">Preserved duplicate</span>}</div><h2 id="detail-title">{finding.title || 'Untitled draft'}</h2><div className="detail-byline"><span className="avatar avatar-small">{initials(finding.researcher?.display_name)}</span><span>Added by <strong>{finding.researcher?.display_name ?? 'Member'}</strong></span><span>·</span><span>{timeAgo(finding.created_at)}</span></div><div className="detail-controls"><label>Status<select value={finding.status} disabled={!canEdit || Boolean(finding.merged_into)} onChange={(event) => onStatus(event.target.value as Status)}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label><button className={`claim-chip ${finding.claimed_by ? 'claimed' : ''}`} disabled={Boolean(finding.merged_into) || Boolean(finding.claimed_by && finding.claimed_by !== currentUser?.id)} onClick={onClaim}><span className="claim-dot" />{finding.claimant ? finding.claimed_by === currentUser?.id ? 'Claimed by you · release' : `Assigned to ${finding.claimant.display_name}` : 'Claim this item'}</button></div>{finding.section && <div className="detail-section"><span>MANUSCRIPT SECTION</span><strong>{finding.section}</strong></div>}<div className="detail-fields">{Object.entries(finding.details).filter(([, value]) => value).map(([key, value]) => <div key={key}><span>{key.replaceAll('_', ' ')}</span>{key === 'url' && value.startsWith('http') ? <a href={value} target="_blank" rel="noreferrer">{value} <ExternalLink size={13} /></a> : <p>{value}</p>}</div>)}</div><div className="detail-actions">{canEdit && !finding.merged_into && <button className="secondary-button" onClick={onEdit}><Pencil size={15} /> Edit finding</button>}{isAdmin && !finding.merged_into && mergeOptions.length > 0 && <div className="merge-controls"><select aria-label="Select finding to merge into" value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}><option value="">Select matching finding…</option>{mergeOptions.map((item) => <option value={item.id} key={item.id}>{item.title.slice(0, 80)}</option>)}</select><button className="secondary-button danger-button" disabled={!mergeTarget} onClick={() => onMerge(mergeTarget)}><Layers3 size={15} /> Preserve & merge</button></div>}</div>{history.length > 0 && <details className="edit-history"><summary>Edit history · {history.length}</summary>{history.map((item) => <div className="history-entry" key={item.id}><strong>{item.editor?.display_name ?? 'Member'} updated this finding</strong><span>{new Date(item.created_at).toLocaleString()}</span>{changedFields(item.before, item.after).length > 0 && <small>Changed: {changedFields(item.before, item.after).join(', ')}</small>}</div>)}</details>}<div className="discussion"><div className="discussion-heading"><div><h3>Discussion</h3><p>Notes and advisor feedback</p></div><span>{comments.length}</span></div><div className="comment-list">{comments.map((comment) => {
    const isOwnComment = comment.author_id === currentUser?.id
    const canDeleteComment = isOwnComment || isAdmin
    const isEditingThis = editingCommentId === comment.id
    const wasEdited = Boolean(comment.updated_at && comment.updated_at !== comment.created_at)
    return (
      <div className="comment" key={comment.id}>
        <span className="avatar avatar-small">{initials(comment.researcher?.display_name)}</span>
        <div>
          <div className="comment-meta">
            <strong>{comment.researcher?.display_name ?? 'Member'}</strong>
            <span>{timeAgo(comment.created_at)}</span>
            {wasEdited && <span className="comment-edited">Edited</span>}
            {!isEditingThis && (isOwnComment || canDeleteComment) && (
              <div className="comment-actions">
                {isOwnComment && (
                  <button type="button" className="subtle-icon" title="Edit comment" aria-label="Edit comment" onClick={() => { setEditingCommentId(comment.id); setEditingCommentBody(comment.body) }}>
                    <Pencil size={13} />
                  </button>
                )}
                {canDeleteComment && (
                  <button type="button" className="subtle-icon danger-icon" title="Delete comment" aria-label="Delete comment" onClick={() => void onDeleteComment(comment.id)}>
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            )}
          </div>
          {isEditingThis ? (
            <div className="comment-edit-box">
              <textarea rows={3} value={editingCommentBody} onChange={(event) => setEditingCommentBody(event.target.value)} />
              <div className="comment-edit-actions">
                <button type="button" className="secondary-button" onClick={() => { setEditingCommentId(null); setEditingCommentBody('') }}>Cancel</button>
                <button type="button" className="primary-button" disabled={savingCommentEdit || !editingCommentBody.trim()} onClick={() => void handleSaveCommentEdit(comment.id)}>{savingCommentEdit ? 'Saving…' : 'Save changes'}</button>
              </div>
            </div>
          ) : (
            <p>{comment.body}</p>
          )}
        </div>
      </div>
    )
  })}{!comments.length && <p className="no-comments">No comments yet. Start the conversation.</p>}</div><form className="comment-form" onSubmit={onComment}><textarea value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Add a comment…" rows={3} /><div><span>Be constructive and specific.</span><button className="primary-button" disabled={commentLoading || !commentText.trim()}>{commentLoading ? 'Posting…' : 'Post comment'}<ArrowRight size={14} /></button></div></form></div><div className="detail-timestamps"><span>Created {new Date(finding.created_at).toLocaleString()}</span><span>Last updated {new Date(finding.updated_at).toLocaleString()}</span></div></div></aside></div>
}

function changedFields(before: Record<string, unknown>, after: Record<string, unknown>) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]) && !['updated_at'].includes(key)).map((key) => key.replaceAll('_', ' '))
}

function ActivityPage({ findings, onSelect }: { findings: Finding[]; onSelect: (finding: Finding) => void }) {
  return <div className="activity-page"><div className="page-heading"><div><div className="eyebrow">RESEARCH UPDATES</div><h1>Activity</h1><p>A chronological view of your latest research updates.</p></div></div><section className="panel activity-panel"><div className="activity-date"><span>RECENT UPDATES</span></div>{findings.map((finding) => <button className="activity-entry" key={finding.id} onClick={() => onSelect(finding)}><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span><span className="activity-line"><strong>{finding.researcher?.display_name ?? 'Member'} {finding.created_at === finding.updated_at ? 'added a finding' : 'updated a finding'}</strong><small>{finding.title || 'Untitled draft'} · {finding.category}</small></span><span className={`status-pill status-${finding.status.toLowerCase().replaceAll(' ', '-')}`}>{finding.status}</span><time>{timeAgo(finding.updated_at)}</time></button>)}{!findings.length && <div className="empty-state"><h3>No activity yet</h3><p>Research updates will show up here.</p></div>}</section></div>
}

function timeAgo(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function normalizeDoi(value?: string | null) {
  return value?.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '') ?? ''
}

export default Appimport { createElement, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Activity, ArrowDownToLine, ArrowRight, BookMarked, BookOpen, Check, ChevronDown, CircleHelp,
  Copy, FilePlus2, FileText, Filter, FlaskConical, FolderOpen, LayoutDashboard, LogOut, Menu,
  MessageSquare, Moon, Paperclip, Plus, Search, ShieldCheck, SlidersHorizontal, Star, Sun,
  Trash2, Upload, User, Users, X, Clock3, Layers3, Sparkles, AlertTriangle, Pencil, ExternalLink,
} from 'lucide-react'
import type { Session } from '@supabase/supabase-js'
import { categories, categoryFields, contributionTargets, statuses, titleField, type Category, type Comment, type Finding, type FindingHistory, type ManuscriptReference, type Researcher, type Status } from './lib/types'
import { isSupabaseConfigured, supabase } from './lib/supabase'
import './App.css'

type View = 'Overview' | 'All findings' | 'Reference library' | 'Project files' | 'Activity'
type FindingDraft = { category: Category; title: string; details: Record<string, string>; status: Status }
type WorkspaceComment = Comment & { updated_at?: string }
type WorkspaceSettings = {
  project_name: string
  project_subtitle: string
  researcher_count: number
  targets: Record<Category, number>
}
type LibraryReference = ManuscriptReference & {
  summary?: string | null
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
  added_by?: string | null
  researcher?: Researcher
}
type ProjectFileCategory = 'Manuscript Version' | 'Explanatory File' | 'Data & Figures' | 'Other'
type ProjectFile = {
  id: string
  title: string
  category: ProjectFileCategory
  version_label: string | null
  description: string | null
  file_path: string
  file_name: string
  file_size: number | null
  is_latest: boolean
  uploaded_by: string | null
  created_at: string
  uploader?: Researcher
}

const projectFileCategories: ProjectFileCategory[] = ['Manuscript Version', 'Explanatory File', 'Data & Figures', 'Other']
const STORAGE_BUCKET = 'workspace-files'

const defaultWorkspaceSettings: WorkspaceSettings = {
  project_name: 'Manuscript project',
  project_subtitle: 'Collaborative review',
  researcher_count: 4,
  targets: { ...contributionTargets },
}

const initialDraft = (category: Category = categories[0]): FindingDraft => ({ category, title: '', details: {}, status: 'Not Started' })
const initials = (name = 'Researcher') => name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join('')
const categoryIcon = (category: Category) => category === categories[0] ? Sparkles : category === categories[1] ? BookOpen : category === categories[2] ? AlertTriangle : category === categories[3] ? FlaskConical : FilePlus2
const todayLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date()).toUpperCase()

function formatFileSize(bytes?: number | null) {
  if (!bytes || bytes <= 0) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function buildStoragePath(folder: string, userId: string, filename: string) {
  const ext = filename.includes('.') ? filename.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').toLowerCase() || 'bin' : 'bin'
  return `${folder}/${userId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`
}

function normalizeSettings(raw: Partial<WorkspaceSettings> | null | undefined): WorkspaceSettings {
  const mergedTargets = { ...contributionTargets }
  if (raw?.targets && typeof raw.targets === 'object') {
    for (const category of categories) {
      const value = Number((raw.targets as Record<string, unknown>)[category])
      if (Number.isFinite(value) && value >= 0) mergedTargets[category] = Math.round(value)
    }
  }
  const researcherCount = Number(raw?.researcher_count)
  return {
    project_name: raw?.project_name?.trim() || defaultWorkspaceSettings.project_name,
    project_subtitle: raw?.project_subtitle?.trim() || defaultWorkspaceSettings.project_subtitle,
    researcher_count: Number.isFinite(researcherCount) && researcherCount >= 1 ? Math.round(researcherCount) : defaultWorkspaceSettings.researcher_count,
    targets: mergedTargets,
  }
}

function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [signUp, setSignUp] = useState(false)
  const [authError, setAuthError] = useState('')
  const [researchers, setResearchers] = useState<Researcher[]>([])
  const [findings, setFindings] = useState<Finding[]>([])
  const [manuscriptReferences, setManuscriptReferences] = useState<LibraryReference[]>([])
  const [projectFiles, setProjectFiles] = useState<ProjectFile[]>([])
  const [settings, setSettings] = useState<WorkspaceSettings>(defaultWorkspaceSettings)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [view, setView] = useState<View>('Overview')
  const [selectedCategory, setSelectedCategory] = useState('All categories')
  const [selectedStatus, setSelectedStatus] = useState('All statuses')
  const [selectedResearcher, setSelectedResearcher] = useState('All researchers')
  const [sectionFilter, setSectionFilter] = useState('All sections')
  const [search, setSearch] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [showProfile, setShowProfile] = useState(false)
  const [showGoals, setShowGoals] = useState(false)
  const [showRefForm, setShowRefForm] = useState(false)
  const [editingRef, setEditingRef] = useState<LibraryReference | null>(null)
  const [showFileForm, setShowFileForm] = useState(false)
  const [showMerged, setShowMerged] = useState(false)
  const [editing, setEditing] = useState<Finding | null>(null)
  const [draft, setDraft] = useState<FindingDraft>(initialDraft())
  const [saving, setSaving] = useState(false)
  const [selectedDetailId, setSelectedDetailId] = useState<string | null>(null)
  const [comments, setComments] = useState<WorkspaceComment[]>([])
  const [history, setHistory] = useState<FindingHistory[]>([])
  const [commentText, setCommentText] = useState('')
  const [commentLoading, setCommentLoading] = useState(false)
  const [darkMode, setDarkMode] = useState(false)
  const [mobileNav, setMobileNav] = useState(false)
  const [yearFilter, setYearFilter] = useState('All years')
  const [severityFilter, setSeverityFilter] = useState('All severities')
  const [verificationFilter, setVerificationFilter] = useState('All verification')
  const searchInput = useRef<HTMLInputElement>(null)
  const detailIdRef = useRef<string | null>(null)
  const researchersRef = useRef<Researcher[]>([])

  useEffect(() => {
    const onShortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setView('All findings')
        window.setTimeout(() => searchInput.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', onShortcut)
    return () => window.removeEventListener('keydown', onShortcut)
  }, [])

  const currentUser = session?.user
  const currentUserId = currentUser?.id
  const myProfile = researchers.find((person) => person.id === currentUserId)
  const isAdmin = myProfile?.role === 'admin'
  const detail = useMemo(
    () => (selectedDetailId ? findings.find((item) => item.id === selectedDetailId) ?? null : null),
    [findings, selectedDetailId],
  )

  const perResearcherTarget = useMemo(
    () => categories.reduce((sum, category) => sum + (settings.targets[category] ?? contributionTargets[category]), 0),
    [settings.targets],
  )
  const totalProjectTarget = Math.max(1, perResearcherTarget * Math.max(1, settings.researcher_count))

  const loadWorkspace = useCallback(async () => {
    if (!supabase || !currentUserId) return
    setLoading(true)
    setError('')
    const [peopleResult, findingsResult, referencesResult, settingsResult, filesResult] = await Promise.all([
      supabase.from('researchers').select('*').order('created_at'),
      supabase.from('findings').select('*').order('updated_at', { ascending: false }),
      supabase.from('manuscript_references').select('*').order('created_at', { ascending: false }),
      supabase.from('workspace_settings').select('*').eq('id', 1).maybeSingle(),
      supabase.from('project_files').select('*').order('created_at', { ascending: false }),
    ])
    if (peopleResult.error || findingsResult.error || referencesResult.error) {
      setError(peopleResult.error?.message ?? findingsResult.error?.message ?? referencesResult.error?.message ?? 'Could not load workspace data.')
      setLoading(false)
      return
    }
    if (!settingsResult.error && settingsResult.data) {
      setSettings(normalizeSettings(settingsResult.data as Partial<WorkspaceSettings>))
    }
    const people = (peopleResult.data ?? []) as Researcher[]
    researchersRef.current = people
    const peopleById = new Map(people.map((person) => [person.id, person]))
    setResearchers(people)
    setManuscriptReferences(((referencesResult.data ?? []) as LibraryReference[]).map((ref) => ({
      ...ref,
      researcher: ref.added_by ? peopleById.get(ref.added_by) : undefined,
    })))
    if (!filesResult.error) {
      setProjectFiles(((filesResult.data ?? []) as ProjectFile[]).map((item) => ({
        ...item,
        uploader: item.uploaded_by ? peopleById.get(item.uploaded_by) : undefined,
      })))
    }
    setFindings(((findingsResult.data ?? []) as Finding[]).map((finding) => ({
      ...finding,
      researcher: peopleById.get(finding.author_id),
      claimant: finding.claimed_by ? peopleById.get(finding.claimed_by) ?? null : null,
    })))
    setLoading(false)
  }, [currentUserId])

  const loadComments = useCallback(async (findingId: string) => {
    if (!supabase) return
    const { data, error: commentError } = await supabase.from('finding_comments').select('*').eq('finding_id', findingId).order('created_at')
    if (commentError) {
      setError(commentError.message)
      return
    }
    const peopleById = new Map(researchersRef.current.map((person) => [person.id, person]))
    setComments(((data ?? []) as WorkspaceComment[]).map((comment) => ({ ...comment, researcher: peopleById.get(comment.author_id) })))
  }, [])

  useEffect(() => {
    detailIdRef.current = selectedDetailId
  }, [selectedDetailId])

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false)
      return
    }
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (sessionError) setAuthError(sessionError.message)
      setSession(data.session)
      setAuthLoading(false)
    })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession)
      setAuthLoading(false)
    })
    return () => subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !currentUserId) return
    void loadWorkspace()
    const channel = supabase.channel(`workspace-${currentUserId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'findings' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'manuscript_references' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'project_files' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'workspace_settings' }, () => void loadWorkspace())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'finding_comments' }, () => {
        if (detailIdRef.current) void loadComments(detailIdRef.current)
      })
      .subscribe()
    return () => { void supabase?.removeChannel(channel) }
  }, [currentUserId, loadWorkspace, loadComments])

  useEffect(() => {
    if (selectedDetailId) void loadComments(selectedDetailId)
    else setComments([])
  }, [selectedDetailId, loadComments])

  useEffect(() => {
    if (!supabase || !selectedDetailId) {
      setHistory([])
      return
    }
    supabase.from('finding_history').select('*').eq('finding_id', selectedDetailId).order('created_at', { ascending: false }).then(({ data, error: historyError }) => {
      if (historyError) setError(historyError.message)
      else {
        const peopleById = new Map(researchers.map((person) => [person.id, person]))
        setHistory(((data ?? []) as FindingHistory[]).map((item) => ({ ...item, editor: peopleById.get(item.editor_id) })))
      }
    })
  }, [selectedDetailId, detail?.updated_at, researchers])

  const activeFindings = useMemo(() => findings.filter((finding) => !finding.merged_into), [findings])
  const filteredFindings = useMemo(() => (showMerged ? findings : activeFindings).filter((finding) => {
    const text = `${finding.title} ${Object.values(finding.details).join(' ')}`.toLowerCase()
    const categoryMatch = selectedCategory === 'All categories' || finding.category === selectedCategory
    const statusMatch = selectedStatus === 'All statuses' || finding.status === selectedStatus
    const researcherMatch = selectedResearcher === 'All researchers' || finding.author_id === selectedResearcher
    const sectionValue = finding.section || finding.details.section || finding.details.location || ''
    const sectionMatch = sectionFilter === 'All sections' || sectionValue === sectionFilter
    const yearMatch = yearFilter === 'All years' || finding.details.year === yearFilter
    const severityMatch = severityFilter === 'All severities' || finding.details.severity === severityFilter
    const verificationMatch = verificationFilter === 'All verification' || (finding.details.verification || 'Awaiting verification') === verificationFilter
    return text.includes(search.toLowerCase()) && categoryMatch && statusMatch && researcherMatch && sectionMatch && yearMatch && severityMatch && verificationMatch
  }), [findings, activeFindings, showMerged, search, selectedCategory, selectedStatus, selectedResearcher, sectionFilter, yearFilter, severityFilter, verificationFilter])

  const completedCount = activeFindings.filter((finding) => ['Completed', 'Accepted'].includes(finding.status)).length
  const completion = Math.min(100, Math.round((completedCount / totalProjectTarget) * 100))
  const duplicateDois = useMemo(() => {
    const doiCounts = new Map<string, number>()
    activeFindings.filter((finding) => finding.category === 'New Scientific References').forEach((finding) => {
      const doi = normalizeDoi(finding.details.doi)
      if (doi) doiCounts.set(doi, (doiCounts.get(doi) ?? 0) + 1)
    })
    const existingDois = new Set(manuscriptReferences.map((reference) => normalizeDoi(reference.doi)).filter(Boolean))
    const manuscriptMatches = activeFindings.filter((finding) => finding.category === 'New Scientific References' && existingDois.has(normalizeDoi(finding.details.doi))).length
    return [...doiCounts.values()].filter((count) => count > 1).length + manuscriptMatches
  }, [activeFindings, manuscriptReferences])

  const openStorageFile = async (filePath: string, downloadName?: string) => {
    if (!supabase) return
    const { data, error: urlError } = await supabase.storage
      .from(STORAGE_BUCKET)
      .createSignedUrl(filePath, 3600, downloadName ? { download: downloadName } : undefined)
    if (urlError || !data?.signedUrl) {
      setError(urlError?.message ?? 'Could not open file.')
      return
    }
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }

  const copyText = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value)
      setNotice(label)
    } catch {
      setError('Could not copy to clipboard.')
    }
  }

  const openNew = (category: Category = categories[0]) => {
    setEditing(null)
    setDraft(initialDraft(category))
    setShowForm(true)
    setError('')
  }
  const openEdit = (finding: Finding) => {
    const { [titleField(finding.category).key]: title = '', ...details } = finding.details
    setEditing(finding)
    setDraft({ category: finding.category, title: finding.title || title, details, status: finding.status })
    setShowForm(true)
    setError('')
  }
  const saveFinding = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !currentUserId) return
    setError('')
    if (draft.category === 'New Scientific References') {
      const doi = normalizeDoi(draft.details.doi)
      if (doi && manuscriptReferences.some((reference) => normalizeDoi(reference.doi) === doi)) {
        setError('This DOI is already in the manuscript reference list. Add a different new paper.')
        return
      }
      if (draft.details.verification === 'Verified' && !draft.details.url?.trim()) {
        setError('Add the publisher or DOI URL before marking this reference verified.')
        return
      }
    }
    setSaving(true)
    const detailPayload = { ...draft.details, [titleField(draft.category).key]: draft.title }
    if (draft.category === 'New Scientific References' && !detailPayload.verification) detailPayload.verification = 'Awaiting verification'
    const payload = {
      category: draft.category,
      title: draft.title.trim(),
      details: detailPayload,
      status: draft.status,
      severity: detailPayload.severity || null,
      section: detailPayload.section || detailPayload.location || null,
    }
    const result = editing
      ? await supabase.from('findings').update(payload).eq('id', editing.id).select().single()
      : await supabase.from('findings').insert({ ...payload, author_id: currentUserId }).select().single()
    if (result.error) {
      setError(result.error.message)
      setSaving(false)
      return
    }
    setNotice(editing ? 'Finding updated successfully.' : 'Finding added to the shared workspace.')
    setShowForm(false)
    setSaving(false)
    await loadWorkspace()
  }

  const saveLibraryReference = async (input: {
    id?: string
    title: string
    authors: string
    year: string
    journal: string
    doi: string
    summary: string
    file: File | null
    removeFile: boolean
    existingFilePath?: string | null
    existingFileName?: string | null
    existingFileSize?: number | null
  }) => {
    if (!supabase || !currentUserId) return 'Session unavailable.'
    const cleanDoi = normalizeDoi(input.doi)
    if (cleanDoi && manuscriptReferences.some((item) => item.id !== input.id && normalizeDoi(item.doi) === cleanDoi)) {
      return 'This DOI already exists in the reference library.'
    }
    let filePath = input.existingFilePath ?? null
    let fileName = input.existingFileName ?? null
    let fileSize = input.existingFileSize ?? null

    if (input.removeFile && filePath) {
      await supabase.storage.from(STORAGE_BUCKET).remove([filePath])
      filePath = null
      fileName = null
      fileSize = null
    }
    if (input.file) {
      const nextPath = buildStoragePath('references', currentUserId, input.file.name)
      const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(nextPath, input.file, { upsert: false })
      if (uploadError) return uploadError.message
      if (filePath) await supabase.storage.from(STORAGE_BUCKET).remove([filePath])
      filePath = nextPath
      fileName = input.file.name
      fileSize = input.file.size
    }

    const parsedYear = input.year.trim() ? Number(input.year.trim()) : null
    const payload = {
      title: input.title.trim(),
      authors: input.authors.trim() || null,
      year: Number.isFinite(parsedYear) ? parsedYear : null,
      journal: input.journal.trim() || null,
      doi: cleanDoi || null,
      summary: input.summary.trim() || null,
      file_path: filePath,
      file_name: fileName,
      file_size: fileSize,
    }

    const result = input.id
      ? await supabase.from('manuscript_references').update(payload).eq('id', input.id)
      : await supabase.from('manuscript_references').insert({ ...payload, added_by: currentUserId })

    if (result.error) return result.error.message
    setNotice(input.id ? 'Reference updated in library.' : 'Reference added to library.')
    await loadWorkspace()
    return ''
  }

  const deleteLibraryReference = async (ref: LibraryReference) => {
    if (!supabase) return
    if (!window.confirm(`Remove "${ref.title}" from the reference library?`)) return
    if (ref.file_path) {
      await supabase.storage.from(STORAGE_BUCKET).remove([ref.file_path])
    }
    const { error: deleteError } = await supabase.from('manuscript_references').delete().eq('id', ref.id)
    if (deleteError) setError(deleteError.message)
    else {
      setNotice('Reference removed from library.')
      await loadWorkspace()
    }
  }

  const uploadProjectFile = async (input: {
    title: string
    category: ProjectFileCategory
    version_label: string
    description: string
    is_latest: boolean
    file: File
  }) => {
    if (!supabase || !currentUserId) return 'Session unavailable.'
    const path = buildStoragePath('project-files', currentUserId, input.file.name)
    const { error: uploadError } = await supabase.storage.from(STORAGE_BUCKET).upload(path, input.file, { upsert: false })
    if (uploadError) return uploadError.message
    const { error: insertError } = await supabase.from('project_files').insert({
      title: input.title.trim(),
      category: input.category,
      version_label: input.version_label.trim() || null,
      description: input.description.trim() || null,
      file_path: path,
      file_name: input.file.name,
      file_size: input.file.size,
      is_latest: input.category === 'Manuscript Version' ? input.is_latest : false,
      uploaded_by: currentUserId,
    })
    if (insertError) {
      await supabase.storage.from(STORAGE_BUCKET).remove([path])
      return insertError.message
    }
    setNotice('File uploaded to project files.')
    await loadWorkspace()
    return ''
  }

  const markLatestVersion = async (item: ProjectFile) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('project_files').update({ is_latest: true }).eq('id', item.id)
    if (updateError) setError(updateError.message)
    else {
      setNotice('Updated latest manuscript version.')
      await loadWorkspace()
    }
  }

  const deleteProjectFile = async (item: ProjectFile) => {
    if (!supabase) return
    if (!window.confirm(`Delete "${item.title}"?`)) return
    await supabase.storage.from(STORAGE_BUCKET).remove([item.file_path])
    const { error: deleteError } = await supabase.from('project_files').delete().eq('id', item.id)
    if (deleteError) setError(deleteError.message)
    else {
      setNotice('File deleted.')
      await loadWorkspace()
    }
  }

  const updateStatus = async (finding: Finding, status: Status) => {
    if (!supabase) return
    const { error: updateError } = await supabase.from('findings').update({ status }).eq('id', finding.id)
    if (updateError) setError(updateError.message)
    else {
      setNotice(`Status updated to ${status}.`)
      await loadWorkspace()
    }
  }

  const claimFinding = async (finding: Finding) => {
    if (!supabase) return
    const { error: claimError } = await supabase.rpc('claim_finding', { finding_id: finding.id })
    if (claimError) setError(claimError.message)
    else {
      setNotice(finding.claimed_by === currentUserId ? 'Claim released.' : 'Finding claimed — your team can see you are working on it.')
      await loadWorkspace()
    }
  }

  const addComment = async (event: FormEvent) => {
    event.preventDefault()
    if (!supabase || !currentUserId || !detail || !commentText.trim()) return
    setCommentLoading(true)
    const { error: addError } = await supabase.from('finding_comments').insert({ finding_id: detail.id, author_id: currentUserId, body: commentText.trim() })
    setCommentLoading(false)
    if (addError) setError(addError.message)
    else {
      setCommentText('')
      await loadComments(detail.id)
    }
  }

  const editComment = async (commentId: string, body: string) => {
    if (!supabase || !detail || !body.trim()) return false
    const { error: updateError } = await supabase.from('finding_comments').update({ body: body.trim() }).eq('id', commentId)
    if (updateError) {
      setError(updateError.message)
      return false
    }
    setNotice('Comment updated.')
    await loadComments(detail.id)
    return true
  }

  const deleteComment = async (commentId: string) => {
    if (!supabase || !detail) return
    if (!window.confirm('Delete this comment?')) return
    const { error: deleteError } = await supabase.from('finding_comments').delete().eq('id', commentId)
    if (deleteError) setError(deleteError.message)
    else {
      setNotice('Comment deleted.')
      await loadComments(detail.id)
    }
  }

  const saveProfile = async (displayName: string, newPassword: string) => {
    if (!supabase || !currentUserId) return 'Session unavailable.'
    const trimmed = displayName.trim()
    if (!trimmed) return 'Display name cannot be empty.'
    const { error: profileError } = await supabase.from('researchers').update({ display_name: trimmed }).eq('id', currentUserId)
    if (profileError) return profileError.message
    const authPayload: { data: { display_name: string }; password?: string } = { data: { display_name: trimmed } }
    if (newPassword) authPayload.password = newPassword
    const { error: authUpdateError } = await supabase.auth.updateUser(authPayload)
    if (authUpdateError) return authUpdateError.message
    setNotice(newPassword ? 'Profile and password updated.' : 'Profile updated.')
    await loadWorkspace()
    return ''
  }

  const saveWorkspaceSettings = async (next: WorkspaceSettings) => {
    if (!supabase) return 'Session unavailable.'
    const normalized = normalizeSettings(next)
    const { error: settingsError } = await supabase
      .from('workspace_settings')
      .update({
        project_name: normalized.project_name,
        project_subtitle: normalized.project_subtitle,
        researcher_count: normalized.researcher_count,
        targets: normalized.targets,
      })
      .eq('id', 1)
    if (settingsError) return settingsError.message
    setSettings(normalized)
    setNotice('Project goals updated.')
    return ''
  }

  const mergeFinding = async (source: Finding, targetId: string) => {
    const target = activeFindings.find((finding) => finding.id === targetId)
    if (!target || !supabase) return
    if (!window.confirm(`Preserve "${source.title}" as a duplicate of "${target.title}"? Its original record and comments will remain available.`)) return
    const { error: mergeError } = await supabase.rpc('merge_findings', { source_id: source.id, target_id: target.id })
    if (mergeError) setError(mergeError.message)
    else {
      setNotice('Duplicate linked to the selected finding; original record and comments are preserved.')
      await loadWorkspace()
      setSelectedDetailId(null)
    }
  }

  const exportData = (format: 'csv' | 'json' | 'report') => {
    const rows = activeFindings
    let content = ''
    let mime = 'text/plain'
    let filename = 'research-workspace'
    if (format === 'json') {
      content = JSON.stringify(rows, null, 2)
      mime = 'application/json'
      filename += '.json'
    } else if (format === 'csv') {
      const quote = (value: unknown) => `"${String(value ?? '').replaceAll('"', '""')}"`
      content = ['id,category,title,researcher,status,severity,section,created_at,updated_at,details',
        ...rows.map((finding) => [finding.id, finding.category, finding.title, finding.researcher?.display_name, finding.status, finding.severity, finding.section, finding.created_at, finding.updated_at, JSON.stringify(finding.details)].map(quote).join(','))].join('\n')
      mime = 'text/csv'
      filename += '.csv'
    } else {
      content = `RESEARCH PAPER IMPROVEMENT REPORT\nProject: ${settings.project_name}\nGenerated ${new Date().toLocaleString()}\n\nSUMMARY\n${activeFindings.length} findings · ${completedCount} completed or accepted · ${completion}% complete (target: ${totalProjectTarget})\n\nFINDINGS\n${rows.map((finding, index) => `${index + 1}. [${finding.category}] ${finding.title}\n   Researcher: ${finding.researcher?.display_name ?? 'Unknown'} | Status: ${finding.status}${finding.section ? ` | Section: ${finding.section}` : ''}\n   ${Object.entries(finding.details).filter(([key, value]) => value && key !== titleField(finding.category).key).map(([key, value]) => `${key.replaceAll('_', ' ')}: ${value}`).join('\n   ')}\n`).join('\n')}`
      filename += '-report.txt'
    }
    const url = URL.createObjectURL(new Blob([content], { type: `${mime};charset=utf-8` }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!supabase) return
    setAuthError('')
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '')
    const password = String(form.get('password') ?? '')
    const result = signUp
      ? await supabase.auth.signUp({ email, password, options: { data: { display_name: String(form.get('name') ?? '').trim() } } })
      : await supabase.auth.signInWithPassword({ email, password })
    if (result.error) setAuthError(result.error.message)
    else if (signUp && !result.data.session) setAuthError('Check your email for a confirmation link, then sign in.')
  }

  const signOut = async () => { await supabase?.auth.signOut() }

  if (!isSupabaseConfigured) return <SetupScreen />
  if (authLoading) return <div className="loading-screen"><div className="loader" /><span>Opening your research workspace…</span></div>
  if (!session) return <AuthScreen signUp={signUp} setSignUp={setSignUp} onSubmit={signIn} error={authError} />

  const navItems: { name: View; icon: typeof LayoutDashboard; count?: number }[] = [
    { name: 'Overview', icon: LayoutDashboard },
    { name: 'All findings', icon: Layers3, count: activeFindings.length },
    { name: 'Reference library', icon: BookMarked, count: manuscriptReferences.length },
    { name: 'Project files', icon: FolderOpen, count: projectFiles.length },
    { name: 'Activity', icon: Activity },
  ]

  return (
    <div className={`app-shell ${darkMode ? 'dark-mode' : ''}`}>
      <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
        <div className="brand-lockup"><div className="brand-mark"><FlaskConical size={20} /></div><div><strong>Papertrail</strong><span>RESEARCH WORKSPACE</span></div><button className="icon-button mobile-close" onClick={() => setMobileNav(false)} aria-label="Close menu"><X size={18} /></button></div>
        <button type="button" className="workspace-switch" onClick={() => { setShowGoals(true); setMobileNav(false) }} title="Project goals & settings">
          <div className="workspace-icon">{initials(settings.project_name) || 'MP'}</div>
          <div><strong>{settings.project_name}</strong><span>{settings.project_subtitle}</span></div>
          <SlidersHorizontal size={16} />
        </button>
        <p className="side-label">WORKSPACE</p>
        <nav className="side-nav">
          {navItems.map(({ name, icon: Icon, count }) => (
            <button key={name} className={view === name ? 'active' : ''} onClick={() => { setView(name); setMobileNav(false) }}>
              <Icon size={18} />
              <span>{name}</span>
              {typeof count === 'number' && <b className="nav-count">{count}</b>}
            </button>
          ))}
        </nav>
        <p className="side-label category-label">CATEGORIES</p>
        <div className="category-nav">
          {categories.map((category) => {
            const Icon = categoryIcon(category)
            return <button key={category} className={selectedCategory === category && view === 'All findings' ? 'active' : ''} onClick={() => { setSelectedCategory(category); setView('All findings'); setMobileNav(false) }}><Icon size={16} /><span>{category}</span><b>{activeFindings.filter((finding) => finding.category === category).length}</b></button>
          })}
        </div>
        <div className="sidebar-bottom">
          <div className="team-mini"><div className="team-avatars">{researchers.slice(0, 4).map((person, index) => <span key={person.id} className={`avatar avatar-${index}`}>{initials(person.display_name)}</span>)}</div><div><strong>{researchers.length} researchers</strong><span>Shared workspace</span></div><Users size={16} /></div>
          <button className="side-action" onClick={() => setDarkMode((value) => !value)}>{darkMode ? <Sun size={17} /> : <Moon size={17} />}<span>{darkMode ? 'Light appearance' : 'Dark appearance'}</span></button>
          <button className="side-action" onClick={signOut}><LogOut size={17} /><span>Sign out</span></button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <button className="icon-button mobile-menu" onClick={() => setMobileNav(true)} aria-label="Open menu"><Menu size={19} /></button>
          <div className="breadcrumb"><span>{settings.project_name}</span><span className="crumb-slash">/</span><strong>{view}</strong></div>
          <div className="topbar-actions">
            <button className="icon-button help-button" aria-label="Project goals" title="Project goals & settings" onClick={() => setShowGoals(true)}><SlidersHorizontal size={17} /></button>
            <div className="top-divider" />
            <button type="button" className="user-chip" onClick={() => setShowProfile(true)} title="Account & profile settings">
              <span className="avatar avatar-user">{initials(myProfile?.display_name)}</span>
              <div><strong>{myProfile?.display_name ?? currentUser?.email}</strong><span>{isAdmin ? 'Administrator' : 'Researcher'}</span></div>
            </button>
          </div>
        </header>

        <div className="page-content">
          {notice && <div className="notice"><Check size={16} />{notice}<button onClick={() => setNotice('')} aria-label="Dismiss"><X size={15} /></button></div>}
          {error && <div className="error-banner"><AlertTriangle size={17} /><span>{error}</span><button onClick={() => setError('')} aria-label="Dismiss"><X size={15} /></button></div>}

          {view === 'Overview' ? (
            <Overview
              findings={activeFindings} researchers={researchers} myProfile={myProfile}
              settings={settings} perResearcherTarget={perResearcherTarget} totalTarget={totalProjectTarget}
              completed={completedCount} completion={completion} duplicateDois={duplicateDois}
              onNew={() => openNew()} onView={() => setView('All findings')}
              onSelect={(finding) => setSelectedDetailId(finding.id)} onExport={exportData}
              onOpenGoals={() => setShowGoals(true)}
            />
          ) : view === 'All findings' ? (
            <div className="findings-page">
              <div className="page-heading"><div><div className="eyebrow">SHARED RESEARCH DATABASE</div><h1>All findings</h1><p>Explore ideas, findings and references from your research team.</p></div><button className="primary-button" onClick={() => openNew()}><Plus size={17} /> Add finding</button></div>
              <div className="filter-toolbar">
                <label className="search-box"><Search size={17} /><input ref={searchInput} placeholder="Search findings, evidence, DOI…" value={search} onChange={(event) => setSearch(event.target.value)} /><kbd>⌘ K</kbd></label>
                <FilterSelect value={selectedCategory} onChange={setSelectedCategory} label="Category" options={['All categories', ...categories]} />
                <FilterSelect value={selectedStatus} onChange={setSelectedStatus} label="Status" options={['All statuses', ...statuses]} />
                <FilterSelect value={selectedResearcher} onChange={setSelectedResearcher} label="Researcher" options={['All researchers', ...researchers.map((person) => person.id)]} labels={Object.fromEntries(researchers.map((person) => [person.id, person.display_name]))} />
                <FilterSelect value={sectionFilter} onChange={setSectionFilter} label="Manuscript section" options={['All sections', ...Array.from(new Set(activeFindings.map((item) => item.section || item.details.section || item.details.location).filter((value): value is string => Boolean(value))))]} />
                <details className="more-filters"><summary><Filter size={15} /> More filters</summary><div className="more-filter-menu">
                  <label>Severity<FilterSelect value={severityFilter} onChange={setSeverityFilter} label="Severity" options={['All severities', 'Critical', 'Major', 'Minor']} /></label>
                  <label>Publication year<FilterSelect value={yearFilter} onChange={setYearFilter} label="Year" options={['All years', ...Array.from(new Set(activeFindings.map((item) => item.details.year).filter(Boolean))).sort((a, b) => Number(b) - Number(a))]} /></label>
                  <label>Reference verification<FilterSelect value={verificationFilter} onChange={setVerificationFilter} label="Verification" options={['All verification', 'Verified', 'Awaiting verification']} /></label>
                </div></details>
              </div>
              <div className="results-meta"><span><strong>{filteredFindings.length}</strong> {filteredFindings.length === 1 ? 'finding' : 'findings'}{search ? ` matching “${search}”` : ''}</span><div className="meta-right"><button className="text-button" onClick={() => setShowMerged((value) => !value)}>{showMerged ? 'Hide preserved duplicates' : `Show preserved duplicates (${findings.filter((item) => item.merged_into).length})`}</button><span>{loading ? 'Updating…' : 'Sorted by last updated'}</span><button className="text-button" onClick={() => exportData('csv')}><ArrowDownToLine size={15} /> Export CSV</button></div></div>
              <div className="findings-list">{filteredFindings.map((finding) => <FindingCard key={finding.id} finding={finding} mergedTargetTitle={findings.find((item) => item.id === finding.merged_into)?.title} currentUserId={currentUserId ?? ''} onOpen={() => setSelectedDetailId(finding.id)} onEdit={() => openEdit(finding)} onClaim={() => void claimFinding(finding)} onStatus={(status) => void updateStatus(finding, status)} isAdmin={isAdmin} />)}
                {!filteredFindings.length && <div className="empty-state"><div className="empty-icon"><Search size={22} /></div><h3>No findings match your filters</h3><p>Try adjusting your search or add a new finding to the workspace.</p><button className="primary-button" onClick={() => openNew()}><Plus size={16} /> Add a finding</button></div>}
              </div>
            </div>
          ) : view === 'Reference library' ? (
            <ReferenceLibraryPage
              references={manuscriptReferences}
              currentUserId={currentUserId ?? ''}
              isAdmin={isAdmin}
              onAdd={() => { setEditingRef(null); setShowRefForm(true) }}
              onEdit={(ref) => { setEditingRef(ref); setShowRefForm(true) }}
              onDelete={(ref) => void deleteLibraryReference(ref)}
              onOpenFile={(path, name) => void openStorageFile(path, name)}
              onCopy={(text, msg) => void copyText(text, msg)}
            />
          ) : view === 'Project files' ? (
            <ProjectFilesPage
              files={projectFiles}
              currentUserId={currentUserId ?? ''}
              isAdmin={isAdmin}
              onUpload={() => setShowFileForm(true)}
              onOpenFile={(path, name) => void openStorageFile(path, name)}
              onMarkLatest={(item) => void markLatestVersion(item)}
              onDelete={(item) => void deleteProjectFile(item)}
            />
          ) : (
            <ActivityPage findings={activeFindings} onSelect={(finding) => setSelectedDetailId(finding.id)} />
          )}
        </div>
      </main>

      {showForm && <FindingForm draft={draft} setDraft={setDraft} editing={editing} findings={activeFindings} manuscriptReferences={manuscriptReferences} saving={saving} error={error} onClose={() => setShowForm(false)} onSave={saveFinding} />}
      {showProfile && <ProfileModal profile={myProfile} email={currentUser?.email ?? ''} isAdmin={isAdmin} onClose={() => setShowProfile(false)} onSave={saveProfile} />}
      {showGoals && <ProjectGoalsModal settings={settings} isAdmin={isAdmin} onClose={() => setShowGoals(false)} onSave={saveWorkspaceSettings} />}
      {showRefForm && <ReferenceFormModal editing={editingRef} references={manuscriptReferences} onClose={() => setShowRefForm(false)} onSave={saveLibraryReference} />}
      {showFileForm && <ProjectFileFormModal onClose={() => setShowFileForm(false)} onSave={uploadProjectFile} />}
      {detail && <FindingDetail finding={detail} findings={activeFindings} history={history} comments={comments} currentUser={currentUser} isAdmin={isAdmin} commentText={commentText} setCommentText={setCommentText} commentLoading={commentLoading} onClose={() => setSelectedDetailId(null)} onComment={addComment} onEditComment={editComment} onDeleteComment={deleteComment} onClaim={() => void claimFinding(detail)} onEdit={() => { setSelectedDetailId(null); openEdit(detail) }} onStatus={(status) => void updateStatus(detail, status)} onMerge={(targetId) => void mergeFinding(detail, targetId)} />}
    </div>
  )
}

function ReferenceLibraryPage({ references, currentUserId, isAdmin, onAdd, onEdit, onDelete, onOpenFile, onCopy }: {
  references: LibraryReference[]; currentUserId: string; isAdmin: boolean
  onAdd: () => void; onEdit: (ref: LibraryReference) => void; onDelete: (ref: LibraryReference) => void
  onOpenFile: (path: string, name?: string) => void; onCopy: (text: string, msg: string) => void
}) {
  const [query, setQuery] = useState('')
  const [year, setYear] = useState('All years')
  const [onlyWithPdf, setOnlyWithPdf] = useState(false)

  const years = useMemo(
    () => Array.from(new Set(references.map((item) => item.year ? String(item.year) : '').filter(Boolean))).sort((a, b) => Number(b) - Number(a)),
    [references],
  )

  const filtered = useMemo(() => references.filter((ref) => {
    const q = query.trim().toLowerCase()
    const hay = `${ref.title} ${ref.authors ?? ''} ${ref.journal ?? ''} ${ref.doi ?? ''} ${ref.summary ?? ''}`.toLowerCase()
    const yearMatch = year === 'All years' || String(ref.year ?? '') === year
    const pdfMatch = !onlyWithPdf || Boolean(ref.file_path)
    return (!q || hay.includes(q)) && yearMatch && pdfMatch
  }), [references, query, year, onlyWithPdf])

  const formatCitation = (ref: LibraryReference) => {
    const parts = [
      ref.authors ? `${ref.authors}` : '',
      ref.year ? `(${ref.year}).` : '',
      `${ref.title}.`,
      ref.journal ? `${ref.journal}.` : '',
      ref.doi ? `https://doi.org/${normalizeDoi(ref.doi)}` : '',
    ].filter(Boolean)
    return parts.join(' ')
  }

  return (
    <div className="library-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">SHARED REFERENCE LIBRARY</div>
          <h1>Reference library</h1>
          <p>Store papers, summaries, DOIs, and PDFs in one place to prevent duplicates and simplify citations.</p>
        </div>
        <button className="primary-button" onClick={onAdd}><Plus size={17} /> Add reference</button>
      </div>

      <div className="filter-toolbar">
        <label className="search-box">
          <Search size={17} />
          <input placeholder="Search title, authors, DOI, summary…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <FilterSelect value={year} onChange={setYear} label="Publication year" options={['All years', ...years]} />
        <button type="button" className={`secondary-button filter-pill ${onlyWithPdf ? 'active' : ''}`} onClick={() => setOnlyWithPdf((v) => !v)}>
          <FileText size={15} /> PDF attached
        </button>
      </div>

      <div className="results-meta">
        <span><strong>{filtered.length}</strong> {filtered.length === 1 ? 'reference' : 'references'}</span>
      </div>

      <div className="library-list">
        {filtered.map((ref) => {
          const cleanDoi = normalizeDoi(ref.doi)
          const canManage = ref.added_by === currentUserId || isAdmin
          return (
            <article className="panel ref-card" key={ref.id}>
              <div className="ref-card-head">
                <div className="ref-card-main">
                  <div className="ref-meta-line">
                    {ref.year && <span className="ref-year">{ref.year}</span>}
                    {ref.journal && <span className="ref-journal">{ref.journal}</span>}
                    {ref.researcher && <span className="ref-adder">Added by {ref.researcher.display_name}</span>}
                  </div>
                  <h3 className="ref-title">{ref.title}</h3>
                  {ref.authors && <p className="ref-authors">{ref.authors}</p>}
                </div>
                {canManage && (
                  <div className="ref-manage">
                    <button className="subtle-icon" title="Edit reference" aria-label="Edit reference" onClick={() => onEdit(ref)}><Pencil size={14} /></button>
                    <button className="subtle-icon danger-icon" title="Delete reference" aria-label="Delete reference" onClick={() => onDelete(ref)}><Trash2 size={14} /></button>
                  </div>
                )}
              </div>

              {ref.summary && (
                <div className="ref-summary">
                  <span>Summary</span>
                  <p>{ref.summary}</p>
                </div>
              )}

              <div className="ref-actions">
                {cleanDoi && (
                  <>
                    <a className="doi-link-chip" href={`https://doi.org/${cleanDoi}`} target="_blank" rel="noreferrer">
                      <span>DOI · {cleanDoi}</span>
                      <ExternalLink size={12} />
                    </a>
                    <button type="button" className="secondary-button ref-btn" onClick={() => onCopy(cleanDoi, 'DOI copied to clipboard.')}>
                      <Copy size={14} /> Copy DOI
                    </button>
                  </>
                )}
                <button type="button" className="secondary-button ref-btn" onClick={() => onCopy(formatCitation(ref), 'Citation copied to clipboard.')}>
                  <Copy size={14} /> Copy citation
                </button>
                {ref.file_path && (
                  <button type="button" className="primary-button ref-btn" onClick={() => onOpenFile(ref.file_path!, ref.file_name ?? undefined)}>
                    <FileText size={14} /> {ref.file_name ? `Open PDF (${formatFileSize(ref.file_size)})` : 'Open PDF'}
                  </button>
                )}
              </div>
            </article>
          )
        })}

        {!filtered.length && (
          <div className="empty-state">
            <div className="empty-icon"><BookMarked size={22} /></div>
            <h3>No references in library yet</h3>
            <p>Add papers with their DOI, summary, and PDF so the whole team can reference them without duplicates.</p>
            <button className="primary-button" onClick={onAdd}><Plus size={16} /> Add reference</button>
          </div>
        )}
      </div>
    </div>
  )
}

function ReferenceFormModal({ editing, references, onClose, onSave }: {
  editing: LibraryReference | null
  references: LibraryReference[]
  onClose: () => void
  onSave: (input: {
    id?: string; title: string; authors: string; year: string; journal: string; doi: string; summary: string
    file: File | null; removeFile: boolean; existingFilePath?: string | null; existingFileName?: string | null; existingFileSize?: number | null
  }) => Promise<string>
}) {
  const [title, setTitle] = useState(editing?.title ?? '')
  const [authors, setAuthors] = useState(editing?.authors ?? '')
  const [year, setYear] = useState(editing?.year ? String(editing.year) : '')
  const [journal, setJournal] = useState(editing?.journal ?? '')
  const [doi, setDoi] = useState(editing?.doi ?? '')
  const [summary, setSummary] = useState(editing?.summary ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [removeFile, setRemoveFile] = useState(false)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const cleanDoi = normalizeDoi(doi)
  const duplicateRef = useMemo(
    () => (cleanDoi ? references.find((item) => item.id !== editing?.id && normalizeDoi(item.doi) === cleanDoi) : undefined),
    [cleanDoi, references, editing?.id],
  )
  const similarTitle = useMemo(() => {
    const q = title.trim().toLowerCase()
    if (q.length < 6) return undefined
    return references.find((item) => item.id !== editing?.id && (item.title.toLowerCase().includes(q) || q.includes(item.title.toLowerCase())))
  }, [title, references, editing?.id])

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim() || duplicateRef) return
    setFormError('')
    setSaving(true)
    const err = await onSave({
      id: editing?.id,
      title,
      authors,
      year,
      journal,
      doi,
      summary,
      file,
      removeFile,
      existingFilePath: editing?.file_path,
      existingFileName: editing?.file_name,
      existingFileSize: editing?.file_size,
    })
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="ref-form-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">REFERENCE LIBRARY</div>
            <h2 id="ref-form-title">{editing ? 'Edit reference' : 'Add reference to library'}</h2>
            <p>Add paper details, a concise summary, DOI, and optional PDF file.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <label className="form-label">Paper title<input required value={title} placeholder="Full title of the scientific paper" onChange={(event) => setTitle(event.target.value)} /></label>
          <div className="form-row-2">
            <label className="form-label">Authors<input value={authors} placeholder="e.g. Mowlaei et al." onChange={(event) => setAuthors(event.target.value)} /></label>
            <label className="form-label">Publication year<input type="number" min={1800} max={2100} value={year} placeholder="e.g. 2024" onChange={(event) => setYear(event.target.value)} /></label>
          </div>
          <div className="form-row-2">
            <label className="form-label">Journal / Conference<input value={journal} placeholder="e.g. Cement and Concrete Composites" onChange={(event) => setJournal(event.target.value)} /></label>
            <label className="form-label">DOI<input value={doi} placeholder="10.xxxx/xxxxx" onChange={(event) => setDoi(event.target.value)} /></label>
          </div>
          {duplicateRef && (
            <div className="duplicate-warning">
              <AlertTriangle size={16} />
              <span>Duplicate DOI detected: “{duplicateRef.title}” is already in the library.</span>
            </div>
          )}
          {!duplicateRef && similarTitle && (
            <div className="reference-note">
              <Sparkles size={16} />
              <span>Similar paper already in library: “{similarTitle.title}”. Check before adding a duplicate.</span>
            </div>
          )}
          <label className="form-label">Summary<textarea rows={4} value={summary} placeholder="Key methods, main results, and why this paper matters to our manuscript…" onChange={(event) => setSummary(event.target.value)} /></label>
          <label className="form-label">
            Paper file (PDF / document, max 50 MB)
            <div className="file-upload-box">
              <Paperclip size={16} />
              <input type="file" accept=".pdf,.doc,.docx,.txt,.rtf" onChange={(event) => { setFile(event.target.files?.[0] ?? null); setRemoveFile(false) }} />
            </div>
            {file && <small className="file-selected-note">{file.name} ({formatFileSize(file.size)})</small>}
            {!file && editing?.file_name && !removeFile && (
              <div className="existing-file-row">
                <span>Current file: {editing.file_name}</span>
                <button type="button" className="text-button" onClick={() => setRemoveFile(true)}>Remove file</button>
              </div>
            )}
          </label>
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><ShieldCheck size={15} /> Protected against duplicate DOIs</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving || Boolean(duplicateRef)}>{saving ? 'Saving…' : editing ? 'Save changes' : 'Save reference'}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ProjectFilesPage({ files, currentUserId, isAdmin, onUpload, onOpenFile, onMarkLatest, onDelete }: {
  files: ProjectFile[]; currentUserId: string; isAdmin: boolean
  onUpload: () => void; onOpenFile: (path: string, name?: string) => void
  onMarkLatest: (item: ProjectFile) => void; onDelete: (item: ProjectFile) => void
}) {
  const [categoryFilter, setCategoryFilter] = useState<'All files' | ProjectFileCategory>('All files')
  const [query, setQuery] = useState('')

  const latestManuscript = useMemo(() => {
    const manuscripts = files.filter((item) => item.category === 'Manuscript Version')
    return manuscripts.find((item) => item.is_latest) ?? manuscripts[0] ?? null
  }, [files])

  const filtered = useMemo(() => files.filter((item) => {
    const q = query.trim().toLowerCase()
    const hay = `${item.title} ${item.version_label ?? ''} ${item.description ?? ''} ${item.file_name}`.toLowerCase()
    const catMatch = categoryFilter === 'All files' || item.category === categoryFilter
    return catMatch && (!q || hay.includes(q))
  }), [files, categoryFilter, query])

  return (
    <div className="files-page">
      <div className="page-heading">
        <div>
          <div className="eyebrow">MANUSCRIPT VERSIONS & ATTACHMENTS</div>
          <h1>Project files</h1>
          <p>Keep manuscript versions, explanatory notes, and shared team files organized in one place.</p>
        </div>
        <button className="primary-button" onClick={onUpload}><Upload size={16} /> Upload file</button>
      </div>

      {latestManuscript && (
        <section className="panel latest-manuscript-card">
          <div className="latest-badge"><Star size={14} /> Latest manuscript version</div>
          <div className="latest-row">
            <div>
              <h2>
                {latestManuscript.title}
                {latestManuscript.version_label && <span className="version-pill">{latestManuscript.version_label}</span>}
              </h2>
              {latestManuscript.description && <p>{latestManuscript.description}</p>}
              <small>
                {latestManuscript.file_name}
                {latestManuscript.file_size ? ` · ${formatFileSize(latestManuscript.file_size)}` : ''}
                {latestManuscript.uploader ? ` · Uploaded by ${latestManuscript.uploader.display_name}` : ''}
                {` · ${timeAgo(latestManuscript.created_at)}`}
              </small>
            </div>
            <button className="primary-button" onClick={() => onOpenFile(latestManuscript.file_path, latestManuscript.file_name)}>
              <ArrowDownToLine size={16} /> Download latest
            </button>
          </div>
        </section>
      )}

      <div className="filter-toolbar">
        <label className="search-box">
          <Search size={17} />
          <input placeholder="Search files, versions, notes…" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <FilterSelect
          value={categoryFilter}
          onChange={(value) => setCategoryFilter(value as 'All files' | ProjectFileCategory)}
          label="File category"
          options={['All files', ...projectFileCategories]}
        />
      </div>

      <div className="results-meta">
        <span><strong>{filtered.length}</strong> {filtered.length === 1 ? 'file' : 'files'}</span>
      </div>

      <div className="files-list">
        {filtered.map((item) => {
          const canManage = item.uploaded_by === currentUserId || isAdmin
          const isLatest = latestManuscript?.id === item.id
          return (
            <article className="panel file-card" key={item.id}>
              <div className="file-card-icon"><FileText size={20} /></div>
              <div className="file-card-body">
                <div className="file-card-tags">
                  <span className="file-cat-pill">{item.category}</span>
                  {item.version_label && <span className="version-pill">{item.version_label}</span>}
                  {isLatest && <span className="latest-pill"><Star size={11} /> Latest</span>}
                </div>
                <h3 className="file-title">{item.title}</h3>
                {item.description && <p className="file-desc">{item.description}</p>}
                <small className="file-meta">
                  {item.file_name}
                  {item.file_size ? ` · ${formatFileSize(item.file_size)}` : ''}
                  {item.uploader ? ` · ${item.uploader.display_name}` : ''}
                  {` · ${timeAgo(item.created_at)}`}
                </small>
              </div>
              <div className="file-card-actions">
                <button className="primary-button ref-btn" onClick={() => onOpenFile(item.file_path, item.file_name)}>
                  <ArrowDownToLine size={14} /> Download
                </button>
                {item.category === 'Manuscript Version' && !isLatest && canManage && (
                  <button className="secondary-button ref-btn" onClick={() => onMarkLatest(item)}>
                    <Star size={14} /> Set as latest
                  </button>
                )}
                {canManage && (
                  <button className="subtle-icon danger-icon" title="Delete file" aria-label="Delete file" onClick={() => onDelete(item)}>
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            </article>
          )
        })}

        {!filtered.length && (
          <div className="empty-state">
            <div className="empty-icon"><FolderOpen size={22} /></div>
            <h3>No project files yet</h3>
            <p>Upload the latest manuscript draft, explanatory documents, or supporting figures for your team.</p>
            <button className="primary-button" onClick={onUpload}><Upload size={16} /> Upload file</button>
          </div>
        )}
      </div>
    </div>
  )
}

function ProjectFileFormModal({ onClose, onSave }: {
  onClose: () => void
  onSave: (input: { title: string; category: ProjectFileCategory; version_label: string; description: string; is_latest: boolean; file: File }) => Promise<string>
}) {
  const [category, setCategory] = useState<ProjectFileCategory>('Manuscript Version')
  const [title, setTitle] = useState('')
  const [versionLabel, setVersionLabel] = useState('')
  const [description, setDescription] = useState('')
  const [isLatest, setIsLatest] = useState(true)
  const [file, setFile] = useState<File | null>(null)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!title.trim()) {
      setFormError('Please enter a file title.')
      return
    }
    if (!file) {
      setFormError('Please select a file to upload.')
      return
    }
    setFormError('')
    setSaving(true)
    const err = await onSave({ title, category, version_label: versionLabel, description, is_latest: isLatest, file })
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="file-form-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">PROJECT FILES</div>
            <h2 id="file-form-title">Upload project file</h2>
            <p>Share a new manuscript version, explanatory note, or supporting dataset with the team.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <div className="form-row-2">
            <label className="form-label">
              File type
              <select value={category} onChange={(event) => setCategory(event.target.value as ProjectFileCategory)}>
                {projectFileCategories.map((item) => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
            <label className="form-label">
              Version label (optional)
              <input value={versionLabel} placeholder="e.g. v2.1" onChange={(event) => setVersionLabel(event.target.value)} />
            </label>
          </div>
          <label className="form-label">Title<input required value={title} placeholder="e.g. Revised Manuscript Draft — Section 3 Updated" onChange={(event) => setTitle(event.target.value)} /></label>
          <label className="form-label">Description / What changed<textarea rows={3} value={description} placeholder="Brief note about this version or explanatory file…" onChange={(event) => setDescription(event.target.value)} /></label>
          {category === 'Manuscript Version' && (
            <label className="checkbox-row">
              <input type="checkbox" checked={isLatest} onChange={(event) => setIsLatest(event.target.checked)} />
              <span>Mark as latest manuscript version</span>
            </label>
          )}
          <label className="form-label">
            Select file (max 50 MB)
            <div className="file-upload-box">
              <Upload size={16} />
              <input type="file" required onChange={(event) => setFile(event.target.files?.[0] ?? null)} />
            </div>
            {file && <small className="file-selected-note">{file.name} ({formatFileSize(file.size)})</small>}
          </label>
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><ShieldCheck size={15} /> Accessible only to workspace researchers</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Uploading…' : 'Upload file'}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ProfileModal({ profile, email, isAdmin, onClose, onSave }: {
  profile?: Researcher; email: string; isAdmin: boolean; onClose: () => void; onSave: (displayName: string, newPassword: string) => Promise<string>
}) {
  const [displayName, setDisplayName] = useState(profile?.display_name ?? '')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setFormError('')
    if (!displayName.trim()) {
      setFormError('Display name cannot be empty.')
      return
    }
    if (newPassword && newPassword.length < 8) {
      setFormError('Password must be at least 8 characters.')
      return
    }
    if (newPassword !== confirmPassword) {
      setFormError('Passwords do not match.')
      return
    }
    setSaving(true)
    const err = await onSave(displayName, newPassword)
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal profile-modal" role="dialog" aria-modal="true" aria-labelledby="profile-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">ACCOUNT SETTINGS</div>
            <h2 id="profile-title">Your profile</h2>
            <p>Update your personal display name or account password.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <div className="profile-header">
            <span className="avatar avatar-user">{initials(displayName || profile?.display_name)}</span>
            <div>
              <strong>{displayName || profile?.display_name || email}</strong>
              <small>{isAdmin ? 'Administrator' : 'Researcher'}</small>
            </div>
          </div>
          <label className="form-label">Email address<input type="email" value={email} disabled /></label>
          <label className="form-label">Display name<input type="text" required value={displayName} placeholder="Your full name" onChange={(event) => setDisplayName(event.target.value)} /></label>
          <div className="form-divider"><span>CHANGE PASSWORD (OPTIONAL)</span></div>
          <label className="form-label">New password<input type="password" value={newPassword} minLength={8} placeholder="Leave blank to keep current password" autoComplete="new-password" onChange={(event) => setNewPassword(event.target.value)} /></label>
          <label className="form-label">Confirm new password<input type="password" value={confirmPassword} minLength={8} placeholder="Repeat new password" autoComplete="new-password" onChange={(event) => setConfirmPassword(event.target.value)} /></label>
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><User size={15} /> Visible to all workspace members</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Cancel</button>
              <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save profile'}</button>
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function ProjectGoalsModal({ settings, isAdmin, onClose, onSave }: {
  settings: WorkspaceSettings; isAdmin: boolean; onClose: () => void; onSave: (next: WorkspaceSettings) => Promise<string>
}) {
  const [draft, setDraft] = useState<WorkspaceSettings>(settings)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState('')

  const perPerson = categories.reduce((sum, category) => sum + Math.max(0, Number(draft.targets[category]) || 0), 0)
  const total = perPerson * Math.max(1, Number(draft.researcher_count) || 1)

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (!isAdmin) return
    setFormError('')
    setSaving(true)
    const err = await onSave(draft)
    setSaving(false)
    if (err) setFormError(err)
    else onClose()
  }

  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="form-modal goals-modal" role="dialog" aria-modal="true" aria-labelledby="goals-title">
        <div className="modal-header">
          <div>
            <div className="eyebrow">PROJECT GOALS</div>
            <h2 id="goals-title">Workspace goals & targets</h2>
            <p>Configure team size and submission targets for each category.</p>
          </div>
          <button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button>
        </div>
        <form onSubmit={handleSubmit} className="finding-form">
          <label className="form-label">Project name<input type="text" required disabled={!isAdmin} value={draft.project_name} onChange={(event) => setDraft({ ...draft, project_name: event.target.value })} /></label>
          <label className="form-label">Project subtitle<input type="text" disabled={!isAdmin} value={draft.project_subtitle} onChange={(event) => setDraft({ ...draft, project_subtitle: event.target.value })} /></label>
          <label className="form-label">Number of researchers<input type="number" min={1} max={50} required disabled={!isAdmin} value={draft.researcher_count} onChange={(event) => setDraft({ ...draft, researcher_count: Math.max(1, Number(event.target.value) || 1) })} /></label>
          <div className="form-divider"><span>PER-RESEARCHER CATEGORY TARGETS</span></div>
          {categories.map((category) => (
            <label className="form-label" key={category}>
              {category}
              <input
                type="number"
                min={0}
                max={200}
                disabled={!isAdmin}
                value={draft.targets[category]}
                onChange={(event) => setDraft({
                  ...draft,
                  targets: { ...draft.targets, [category]: Math.max(0, Number(event.target.value) || 0) },
                })}
              />
            </label>
          ))}
          <div className="settings-summary">
            <div><span>Target per researcher</span><strong>{perPerson}</strong></div>
            <div><span>Total project target</span><strong>{total}</strong></div>
          </div>
          {!isAdmin && <div className="reference-note"><ShieldCheck size={16} /><span>Only workspace administrators can modify project goals.</span></div>}
          {formError && <div className="auth-error"><AlertTriangle size={15} />{formError}</div>}
          <div className="form-footer">
            <span><ShieldCheck size={15} /> Applies to all dashboard progress charts</span>
            <div>
              <button type="button" className="secondary-button" onClick={onClose}>Close</button>
              {isAdmin && <button className="primary-button" type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save goals'}</button>}
            </div>
          </div>
        </form>
      </section>
    </div>
  )
}

function SetupScreen() {
  return <div className="setup-screen"><div className="setup-card"><div className="brand-mark"><FlaskConical size={22} /></div><div className="eyebrow">PAPERTRAIL · RESEARCH WORKSPACE</div><h1>Connect your workspace</h1><p>To securely load team accounts and shared findings, configure your Supabase project connection.</p><ol><li>Create a Supabase project and run <code>supabase/migrations/20261128000000_initial_schema.sql</code>.</li><li>Copy <code>.env.example</code> to <code>.env.local</code> and enter your project URL and anon key.</li><li>Restart the development server. The anon key is designed for browser use; protect data with the included RLS policies.</li></ol><div className="setup-note"><ShieldCheck size={18} /><span>Database credentials and service-role keys are never included in the frontend.</span></div></div></div>
}

function AuthScreen({ signUp, setSignUp, onSubmit, error }: { signUp: boolean; setSignUp: (value: boolean) => void; onSubmit: (event: FormEvent<HTMLFormElement>) => void; error: string }) {
  return <div className="auth-screen"><section className="auth-story"><div className="brand-lockup"><div className="brand-mark"><FlaskConical size={20} /></div><div><strong>Papertrail</strong><span>RESEARCH WORKSPACE</span></div></div><div className="story-content"><div className="eyebrow">ONE MANUSCRIPT. FOUR PERSPECTIVES.</div><h1>Better research,<br />together.</h1><p>A shared space for turning thoughtful peer review into a stronger scientific paper.</p><div className="story-points"><div><span className="story-icon"><Sparkles size={17} /></span><div><strong>Ideas without overlap</strong><small>See what your collaborators are already exploring.</small></div></div><div><span className="story-icon"><Activity size={17} /></span><div><strong>Progress with purpose</strong><small>Track every suggestion from first thought to accepted change.</small></div></div></div></div><div className="story-footer">A more considered way to revise.</div></section><section className="auth-panel"><div className="auth-card"><div className="eyebrow">{signUp ? 'JOIN YOUR RESEARCH TEAM' : 'WELCOME BACK'}</div><h2>{signUp ? 'Create your account' : 'Sign in to Papertrail'}</h2><p>{signUp ? 'Create a profile to contribute to the shared manuscript review.' : 'Pick up where your team left off.'}</p><form onSubmit={onSubmit}>{signUp && <label>Your name<input name="name" type="text" placeholder="e.g. Alex Morgan" autoComplete="name" required /></label>}<label>Email address<input name="email" type="email" placeholder="you@university.edu" autoComplete="email" required /></label><label>Password<input name="password" type="password" placeholder="At least 8 characters" minLength={8} autoComplete={signUp ? 'new-password' : 'current-password'} required /></label>{error && <div className="auth-error"><AlertTriangle size={15} />{error}</div>}<button className="primary-button auth-submit" type="submit">{signUp ? 'Create account' : 'Sign in'}<ArrowRight size={16} /></button></form><div className="auth-toggle">{signUp ? 'Already have an account?' : 'New to the workspace?'} <button onClick={() => setSignUp(!signUp)}>{signUp ? 'Sign in' : 'Create your account'}</button></div><div className="auth-security"><ShieldCheck size={15} />Only invited researchers can access shared workspace data.</div></div></section></div>
}

function Overview({ findings, researchers, myProfile, settings, perResearcherTarget, totalTarget, completed, completion, duplicateDois, onNew, onView, onSelect, onExport, onOpenGoals }: {
  findings: Finding[]; researchers: Researcher[]; myProfile?: Researcher; settings: WorkspaceSettings; perResearcherTarget: number; totalTarget: number; completed: number; completion: number; duplicateDois: number
  onNew: () => void; onView: () => void; onSelect: (finding: Finding) => void; onExport: (format: 'csv' | 'json' | 'report') => void; onOpenGoals: () => void
}) {
  const pending = findings.filter((finding) => !['Completed', 'Accepted', 'Rejected'].includes(finding.status)).length
  const myCount = findings.filter((finding) => finding.author_id === myProfile?.id).length
  const safePerTarget = Math.max(1, perResearcherTarget)
  const progress = (researcher: Researcher) => {
    const count = findings.filter((finding) => finding.author_id === researcher.id).length
    return { count, target: perResearcherTarget, pct: Math.min(100, Math.round((count / safePerTarget) * 100)) }
  }
  const recent = findings.slice(0, 5)
  return <div className="overview-page">
    <div className="welcome-row"><div><div className="eyebrow">{todayLabel}</div><h1>Good morning{myProfile?.display_name ? `, ${myProfile.display_name.split(' ')[0]}` : ''} <span>✦</span></h1><p>Make your next manuscript revision count.</p></div><div className="heading-actions"><button className="secondary-button" onClick={() => onExport('report')}><ArrowDownToLine size={16} /> Final report</button><button className="primary-button" onClick={onNew}><Plus size={17} /> Add finding</button></div></div>
    <section className="overview-banner"><div className="banner-orbit orbit-one" /><div className="banner-orbit orbit-two" /><div className="banner-content"><div className="banner-kicker"><span className="banner-icon"><FlaskConical size={18} /></span> MANUSCRIPT REVISION</div><h2>Small discoveries. Stronger science.</h2><p>Four researchers, one shared goal. Capture every insight and build a more compelling paper together.</p><button className="banner-link" onClick={onView}>Explore all findings <ArrowRight size={16} /></button></div><div className="banner-art"><div className="art-ring"><div className="art-center"><BookOpen size={29} /></div><span className="orbit-dot dot-a"><Sparkles size={16} /></span><span className="orbit-dot dot-b"><FlaskConical size={16} /></span><span className="orbit-dot dot-c"><Layers3 size={15} /></span></div></div></section>
    <div className="metric-grid">
      <MetricCard icon={Layers3} label="Total findings" value={findings.length} note="Across all categories" tone="blue" />
      <MetricCard icon={Check} label="Completed tasks" value={completed} note={`${findings.length ? Math.round(completed / findings.length * 100) : 0}% of submitted findings`} tone="green" />
      <MetricCard icon={Clock3} label="In progress" value={pending} note="Active and awaiting review" tone="amber" />
      <MetricCard icon={Users} label="Your contributions" value={myCount} note="Findings submitted by you" tone="purple" />
    </div>
    <div className="dashboard-grid">
      <section className="panel progress-panel"><div className="panel-heading"><div><h3>Team contribution</h3><p>Submissions toward each researcher’s {perResearcherTarget}-item target</p></div><button className="subtle-icon" onClick={onOpenGoals} title="Configure project goals"><CircleHelp size={17} /></button></div><div className="progress-list">{researchers.map((researcher, index) => {
        const stats = progress(researcher)
        return <div className="researcher-progress" key={researcher.id}><span className={`avatar avatar-${index}`}>{initials(researcher.display_name)}</span><div className="researcher-info"><div className="researcher-line"><strong>{researcher.display_name}</strong><span>{stats.count} <i>/ {stats.target}</i></span></div><div className="progress-track"><span style={{ width: `${stats.pct}%` }} /></div></div><b className="progress-pct">{stats.pct}%</b></div>
      })}{!researchers.length && <div className="soft-empty">Your collaborators will appear here once they join.</div>}</div><div className="category-targets">{categories.map((category) => {
        const Icon = categoryIcon(category)
        const catTarget = (settings.targets[category] ?? contributionTargets[category]) * settings.researcher_count
        return <div key={category}><span><Icon size={14} />{category}</span><strong>{findings.filter((finding) => finding.category === category).length}<i> / {catTarget}</i></strong></div>
      })}</div></section>
      <section className="panel completion-panel"><div className="panel-heading"><div><h3>Project completion</h3><p>Completed work toward {totalTarget} expected submissions</p></div><button className="link-button" onClick={onOpenGoals}>Edit goals</button></div><div className="donut-wrap"><div className="donut" style={{ background: `conic-gradient(#4c80e6 ${completion * 3.6}deg, #edf1f8 ${completion * 3.6}deg)` }}><div><strong>{completion}%</strong><span>complete</span></div></div></div><div className="completion-legend"><span><i className="legend-blue" /> Completed / accepted <b>{completed}</b></span><span><i className="legend-gray" /> Expected tasks remaining <b>{Math.max(0, totalTarget - completed)}</b></span></div><div className="duplicate-alert"><span className="alert-count">{duplicateDois}</span><div><strong>{duplicateDois ? 'Potential DOI duplicates' : 'No duplicate DOIs found'}</strong><small>{duplicateDois ? 'Review matching references before merging.' : 'Reference list is looking clear.'}</small></div><AlertTriangle size={17} /></div></section>
    </div>
    <div className="lower-grid"><section className="panel recent-panel"><div className="panel-heading"><div><h3>Recent activity</h3><p>The latest updates from your team</p></div><button className="link-button" onClick={onView}>View all <ArrowRight size={15} /></button></div><div className="recent-list">{recent.map((finding) => <button className="recent-item" key={finding.id} onClick={() => onSelect(finding)}><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span><span className="recent-copy"><strong>{finding.title || 'Untitled draft'}</strong><small><b>{finding.researcher?.display_name ?? 'Researcher'}</b> · {finding.category}</small></span><span className={`status-pill status-${finding.status.toLowerCase().replaceAll(' ', '-')}`}>{finding.status}</span><span className="recent-time">{timeAgo(finding.updated_at)}</span></button>)}
        {!recent.length && <div className="recent-empty"><span className="empty-icon"><Sparkles size={20} /></span><div><strong>Start your shared review</strong><p>Add the first finding to make it visible to your team.</p><button className="text-button" onClick={onNew}>Add your first finding <ArrowRight size={14} /></button></div></div>}
      </div></section><section className="panel quick-panel"><div className="panel-heading"><div><h3>Quick actions</h3><p>Keep your review moving</p></div></div><button className="quick-action" onClick={onNew}><span className="quick-icon quick-blue"><FilePlus2 size={18} /></span><span><strong>Add a finding</strong><small>Capture a new insight</small></span><ArrowRight size={16} /></button><button className="quick-action" onClick={onView}><span className="quick-icon quick-lilac"><Search size={18} /></span><span><strong>Explore database</strong><small>Search team contributions</small></span><ArrowRight size={16} /></button><button className="quick-action" onClick={() => onExport('json')}><span className="quick-icon quick-green"><ArrowDownToLine size={18} /></span><span><strong>Export workspace</strong><small>Download data as JSON</small></span><ArrowRight size={16} /></button><div className="you-added"><div className="you-added-art"><MessageSquare size={18} /></div><span><strong>Every perspective matters.</strong><small>You've contributed {myCount} {myCount === 1 ? 'finding' : 'findings'} so far.</small></span></div></section></div>
    <footer className="page-footer"><span>Papertrail research workspace</span><span>Made for better science <span className="footer-spark">✦</span></span></footer>
  </div>
}

function MetricCard({ icon: Icon, label, value, note, tone }: { icon: typeof LayoutDashboard; label: string; value: number; note: string; tone: string }) {
  return <div className="metric-card"><div className={`metric-icon metric-${tone}`}><Icon size={18} /></div><span className="metric-label">{label}</span><strong className="metric-value">{value.toLocaleString()}</strong><span className="metric-note">{note}</span><span className={`metric-spark spark-${tone}`}><i /><i /><i /><i /><i /><i /><i /></span></div>
}

function FilterSelect({ value, onChange, label, options, labels = {} }: { value: string; onChange: (value: string) => void; label: string; options: string[]; labels?: Record<string, string> }) {
  return <label className="filter-select"><span className="sr-only">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option value={option} key={option}>{labels[option] ?? option}</option>)}</select><ChevronDown size={14} /></label>
}

function CategorySymbol({ category }: { category: Category }) {
  return createElement(categoryIcon(category), { size: 15 })
}

function FindingCard({ finding, mergedTargetTitle, currentUserId, onOpen, onEdit, onClaim, onStatus, isAdmin }: {
  finding: Finding; mergedTargetTitle?: string; currentUserId: string; onOpen: () => void; onEdit: () => void; onClaim: () => void; onStatus: (status: Status) => void; isAdmin: boolean
}) {
  const canEdit = finding.author_id === currentUserId || finding.claimed_by === currentUserId || isAdmin
  const isReference = finding.category === 'New Scientific References'
  const doi = normalizeDoi(finding.details.doi)
  return <article className={`finding-card ${finding.merged_into ? 'finding-merged' : ''}`}>
    <div className="finding-card-main"><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span><div className="finding-main-copy"><div className="finding-kicker">{finding.category}<span>·</span><span>{finding.section || finding.details.location || 'Section not specified'}</span></div><button className="finding-title" onClick={onOpen}>{finding.title || 'Untitled draft'}</button><p className="finding-description">{finding.details.description || finding.details.relevance || finding.details.findings || 'No description added yet.'}</p><div className="finding-tags">{finding.merged_into && <span className="doi-tag">Preserved duplicate{mergedTargetTitle ? ` · linked to ${mergedTargetTitle}` : ''}</span>}{finding.details.severity && <span className={`severity severity-${finding.details.severity.toLowerCase()}`}>{finding.details.severity} severity</span>}{isReference && <span className={`verification ${finding.details.verification === 'Verified' ? 'verified' : ''}`}><i />{finding.details.verification || 'Awaiting verification'}</span>}{doi && <span className="doi-tag">DOI · {doi}</span>}</div></div></div>
    <div className="finding-card-side"><div className="author-line"><span className="avatar avatar-small">{initials(finding.researcher?.display_name)}</span><span>{finding.researcher?.display_name ?? 'Researcher'}</span></div>{finding.merged_into ? <span className="claim-chip">Original details and discussion retained</span> : finding.claimant ? <button className="claim-chip claimed" disabled={finding.claimed_by !== currentUserId} onClick={onClaim} title={finding.claimed_by === currentUserId ? 'Release claim' : `Claimed by ${finding.claimant.display_name}`}><span className="claim-dot" />{finding.claimed_by === currentUserId ? 'You’re working on it' : `Claimed · ${finding.claimant.display_name.split(' ')[0]}`}</button> : <button className="claim-button" onClick={onClaim}><span className="claim-dot" />Claim this item</button>}<div className="status-control"><select aria-label="Update status" disabled={!canEdit || Boolean(finding.merged_into)} value={finding.status} onChange={(event) => onStatus(event.target.value as Status)}>{statuses.map((status) => <option key={status}>{status}</option>)}</select><ChevronDown size={13} /></div><div className="card-bottom"><span className="updated-time">Updated {timeAgo(finding.updated_at)}</span><div className="card-actions"><button className="subtle-icon" title="Open discussion" onClick={onOpen}><MessageSquare size={15} /></button>{canEdit && !finding.merged_into && <button className="subtle-icon" title="Edit finding" onClick={onEdit}><Pencil size={14} /></button>}{isAdmin && !finding.merged_into && <button className="subtle-icon" title="Preserve and merge duplicate" onClick={onOpen}><Layers3 size={15} /></button>}</div></div></div>
  </article>
}

function FindingForm({ draft, setDraft, editing, findings, manuscriptReferences, saving, error, onClose, onSave }: {
  draft: FindingDraft; setDraft: (draft: FindingDraft) => void; editing: Finding | null; findings: Finding[]; manuscriptReferences: ManuscriptReference[]; saving: boolean; error: string; onClose: () => void; onSave: (event: FormEvent) => void
}) {
  const titleMeta = titleField(draft.category)
  const similar = findings.filter((finding) => {
    if (finding.id === editing?.id || finding.category !== draft.category) return false
    const title = draft.title.trim().toLowerCase()
    const doi = normalizeDoi(draft.details.doi)
    const existingDoi = normalizeDoi(finding.details.doi)
    return (title.length > 3 && (finding.title.toLowerCase().includes(title) || title.includes(finding.title.toLowerCase()))) || Boolean(doi && existingDoi && doi === existingDoi)
  }).slice(0, 3)
  const matchingManuscriptReference = manuscriptReferences.find((reference) => normalizeDoi(reference.doi) && normalizeDoi(reference.doi) === normalizeDoi(draft.details.doi))
  const setField = (key: string, value: string) => setDraft({ ...draft, details: { ...draft.details, [key]: value } })
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><section className="form-modal" role="dialog" aria-modal="true" aria-labelledby="form-title"><div className="modal-header"><div><div className="eyebrow">{editing ? 'UPDATE YOUR CONTRIBUTION' : 'CONTRIBUTE TO THE TEAM'}</div><h2 id="form-title">{editing ? 'Edit finding' : 'Add a finding'}</h2><p>Drafts can be saved before every field is complete.</p></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={19} /></button></div><form onSubmit={onSave} className="finding-form">
    <label className="form-label">Category<select required value={draft.category} disabled={Boolean(editing)} onChange={(event) => setDraft(initialDraft(event.target.value as Category))}>{categories.map((category) => <option key={category}>{category}</option>)}</select></label>
    <div className="form-divider"><span>YOUR FINDING</span></div>
    <label className="form-label">{titleMeta.label}<input required value={draft.title} placeholder="Give your finding a clear, specific title" onChange={(event) => setDraft({ ...draft, title: event.target.value })} /></label>
    {categoryFields[draft.category].map((field) => <label className="form-label" key={field.key}>{field.label}{field.key === 'problem_type' ? <select value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)}><option value="">Select a type</option>{['Scientific', 'Methodological', 'Statistical', 'Analytical', 'Structural', 'Writing'].map((value) => <option key={value}>{value}</option>)}</select> : field.key === 'severity' ? <select value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)}><option value="">Select severity</option>{['Critical', 'Major', 'Minor'].map((value) => <option key={value}>{value}</option>)}</select> : field.key === 'existing_data' || field.key === 'verification' ? <select value={draft.details[field.key] ?? (field.key === 'verification' ? 'Awaiting verification' : '')} onChange={(event) => setField(field.key, event.target.value)}><option value="">Select an option</option>{(field.key === 'verification' ? ['Awaiting verification', 'Verified'] : ['Yes', 'No', 'Partly']).map((value) => <option key={value}>{value}</option>)}</select> : field.key === 'year' ? <input type="number" min="1800" max="2100" placeholder="e.g. 2024" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} /> : field.key === 'doi' ? <input type="text" placeholder="10.xxxx/xxxxx" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} /> : field.key === 'url' ? <input type="url" placeholder="https://doi.org/10.xxxx/xxxxx" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} /> : <textarea required={field.required} rows={field.key === 'description' || field.key === 'relevance' ? 3 : 2} placeholder="Add details when you have them…" value={draft.details[field.key] ?? ''} onChange={(event) => setField(field.key, event.target.value)} />}</label>)}
    {draft.category === 'New Scientific References' && <div className="reference-note"><ShieldCheck size={17} /><span>References are not automatically verified. Add a DOI or publisher URL and mark the status only after checking the source.</span></div>}
    {draft.category === 'New Scientific References' && draft.details.doi?.trim() && findings.some((finding) => finding.id !== editing?.id && finding.category === 'New Scientific References' && normalizeDoi(finding.details.doi) === normalizeDoi(draft.details.doi)) && <div className="duplicate-warning"><AlertTriangle size={16} /><span>This DOI appears in another submission. Review it before adding; duplicate records are preserved for review.</span></div>}
    {draft.category === 'New Scientific References' && matchingManuscriptReference && <div className="duplicate-warning"><AlertTriangle size={16} /><span>This DOI is already in the manuscript reference list: “{matchingManuscriptReference.title}”. Choose a different paper.</span></div>}
    {similar.length > 0 && <div className="similar-panel"><div><Sparkles size={15} /> Similar team findings</div>{similar.map((finding) => <div className="similar-item" key={finding.id}><strong>{finding.title}</strong><span>by {finding.researcher?.display_name ?? 'a researcher'} · {finding.status}</span></div>)}</div>}
    <label className="form-label">Status<select value={draft.status} onChange={(event) => setDraft({ ...draft, status: event.target.value as Status })}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label>
    {error && <div className="auth-error"><AlertTriangle size={15} />{error}</div>}
    <div className="form-footer"><span><ShieldCheck size={15} /> Shared with all workspace researchers</span><div><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" type="submit" disabled={saving || Boolean(matchingManuscriptReference)}>{saving ? 'Saving…' : matchingManuscriptReference ? 'Already in reference list' : editing ? 'Save changes' : 'Save finding'} {!saving && !matchingManuscriptReference && <ArrowRight size={15} />}</button></div></div>
  </form></section></div>
}

function FindingDetail({ finding, findings, history, comments, currentUser, isAdmin, commentText, setCommentText, commentLoading, onClose, onComment, onEditComment, onDeleteComment, onClaim, onEdit, onStatus, onMerge }: {
  finding: Finding; findings: Finding[]; history: FindingHistory[]; comments: WorkspaceComment[]; currentUser?: { id: string }; isAdmin: boolean; commentText: string; setCommentText: (value: string) => void; commentLoading: boolean; onClose: () => void; onComment: (event: FormEvent) => void; onEditComment: (commentId: string, body: string) => Promise<boolean>; onDeleteComment: (commentId: string) => Promise<void>; onClaim: () => void; onEdit: () => void; onStatus: (status: Status) => void; onMerge: (targetId: string) => void
}) {
  const canEdit = finding.author_id === currentUser?.id || finding.claimed_by === currentUser?.id || isAdmin
  const [mergeTarget, setMergeTarget] = useState('')
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null)
  const [editingCommentBody, setEditingCommentBody] = useState('')
  const [savingCommentEdit, setSavingCommentEdit] = useState(false)
  const mergeOptions = findings.filter((item) => item.id !== finding.id)

  const handleSaveCommentEdit = async (commentId: string) => {
    if (!editingCommentBody.trim()) return
    setSavingCommentEdit(true)
    const ok = await onEditComment(commentId, editingCommentBody)
    setSavingCommentEdit(false)
    if (ok) {
      setEditingCommentId(null)
      setEditingCommentBody('')
    }
  }

  return <div className="modal-backdrop detail-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}><aside className="detail-panel" role="dialog" aria-modal="true" aria-labelledby="detail-title"><div className="detail-top"><button className="back-button" onClick={onClose}>← <span>Back to findings</span></button><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div><div className="detail-scroll"><div className="detail-category"><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span>{finding.category}{finding.merged_into && <span className="status-pill status-rejected">Preserved duplicate</span>}</div><h2 id="detail-title">{finding.title || 'Untitled draft'}</h2><div className="detail-byline"><span className="avatar avatar-small">{initials(finding.researcher?.display_name)}</span><span>Added by <strong>{finding.researcher?.display_name ?? 'Researcher'}</strong></span><span>·</span><span>{timeAgo(finding.created_at)}</span></div><div className="detail-controls"><label>Status<select value={finding.status} disabled={!canEdit || Boolean(finding.merged_into)} onChange={(event) => onStatus(event.target.value as Status)}>{statuses.map((status) => <option key={status}>{status}</option>)}</select></label><button className={`claim-chip ${finding.claimed_by ? 'claimed' : ''}`} disabled={Boolean(finding.merged_into) || Boolean(finding.claimed_by && finding.claimed_by !== currentUser?.id)} onClick={onClaim}><span className="claim-dot" />{finding.claimant ? finding.claimed_by === currentUser?.id ? 'Claimed by you · release' : `Claimed by ${finding.claimant.display_name}` : 'Claim this item'}</button></div>{finding.section && <div className="detail-section"><span>MANUSCRIPT SECTION</span><strong>{finding.section}</strong></div>}<div className="detail-fields">{Object.entries(finding.details).filter(([, value]) => value).map(([key, value]) => <div key={key}><span>{key.replaceAll('_', ' ')}</span>{key === 'url' && value.startsWith('http') ? <a href={value} target="_blank" rel="noreferrer">{value} <ExternalLink size={13} /></a> : <p>{value}</p>}</div>)}</div><div className="detail-actions">{canEdit && !finding.merged_into && <button className="secondary-button" onClick={onEdit}><Pencil size={15} /> Edit finding</button>}{isAdmin && !finding.merged_into && mergeOptions.length > 0 && <div className="merge-controls"><select aria-label="Select finding to merge into" value={mergeTarget} onChange={(event) => setMergeTarget(event.target.value)}><option value="">Select matching finding…</option>{mergeOptions.map((item) => <option value={item.id} key={item.id}>{item.title.slice(0, 80)}</option>)}</select><button className="secondary-button danger-button" disabled={!mergeTarget} onClick={() => onMerge(mergeTarget)}><Layers3 size={15} /> Preserve & merge</button></div>}</div>{history.length > 0 && <details className="edit-history"><summary>Edit history · {history.length}</summary>{history.map((item) => <div className="history-entry" key={item.id}><strong>{item.editor?.display_name ?? 'Researcher'} updated this finding</strong><span>{new Date(item.created_at).toLocaleString()}</span>{changedFields(item.before, item.after).length > 0 && <small>Changed: {changedFields(item.before, item.after).join(', ')}</small>}</div>)}</details>}<div className="discussion"><div className="discussion-heading"><div><h3>Discussion</h3><p>Share thoughts with your collaborators</p></div><span>{comments.length}</span></div><div className="comment-list">{comments.map((comment) => {
    const isOwnComment = comment.author_id === currentUser?.id
    const canDeleteComment = isOwnComment || isAdmin
    const isEditingThis = editingCommentId === comment.id
    const wasEdited = Boolean(comment.updated_at && comment.updated_at !== comment.created_at)
    return (
      <div className="comment" key={comment.id}>
        <span className="avatar avatar-small">{initials(comment.researcher?.display_name)}</span>
        <div>
          <div className="comment-meta">
            <strong>{comment.researcher?.display_name ?? 'Researcher'}</strong>
            <span>{timeAgo(comment.created_at)}</span>
            {wasEdited && <span className="comment-edited">Edited</span>}
            {!isEditingThis && (isOwnComment || canDeleteComment) && (
              <div className="comment-actions">
                {isOwnComment && (
                  <button type="button" className="subtle-icon" title="Edit comment" aria-label="Edit comment" onClick={() => { setEditingCommentId(comment.id); setEditingCommentBody(comment.body) }}>
                    <Pencil size={13} />
                  </button>
                )}
                {canDeleteComment && (
                  <button type="button" className="subtle-icon danger-icon" title="Delete comment" aria-label="Delete comment" onClick={() => void onDeleteComment(comment.id)}>
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            )}
          </div>
          {isEditingThis ? (
            <div className="comment-edit-box">
              <textarea rows={3} value={editingCommentBody} onChange={(event) => setEditingCommentBody(event.target.value)} />
              <div className="comment-edit-actions">
                <button type="button" className="secondary-button" onClick={() => { setEditingCommentId(null); setEditingCommentBody('') }}>Cancel</button>
                <button type="button" className="primary-button" disabled={savingCommentEdit || !editingCommentBody.trim()} onClick={() => void handleSaveCommentEdit(comment.id)}>{savingCommentEdit ? 'Saving…' : 'Save changes'}</button>
              </div>
            </div>
          ) : (
            <p>{comment.body}</p>
          )}
        </div>
      </div>
    )
  })}{!comments.length && <p className="no-comments">No comments yet. Start the conversation.</p>}</div><form className="comment-form" onSubmit={onComment}><textarea value={commentText} onChange={(event) => setCommentText(event.target.value)} placeholder="Add a comment…" rows={3} /><div><span>Be constructive and specific.</span><button className="primary-button" disabled={commentLoading || !commentText.trim()}>{commentLoading ? 'Posting…' : 'Post comment'}<ArrowRight size={14} /></button></div></form></div><div className="detail-timestamps"><span>Created {new Date(finding.created_at).toLocaleString()}</span><span>Last updated {new Date(finding.updated_at).toLocaleString()}</span></div></div></aside></div>
}

function changedFields(before: Record<string, unknown>, after: Record<string, unknown>) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]) && !['updated_at'].includes(key)).map((key) => key.replaceAll('_', ' '))
}

function ActivityPage({ findings, onSelect }: { findings: Finding[]; onSelect: (finding: Finding) => void }) {
  return <div className="activity-page"><div className="page-heading"><div><div className="eyebrow">TEAM UPDATES</div><h1>Activity</h1><p>A chronological view of your team's latest research.</p></div></div><section className="panel activity-panel"><div className="activity-date"><span>RECENT UPDATES</span></div>{findings.map((finding) => <button className="activity-entry" key={finding.id} onClick={() => onSelect(finding)}><span className={`category-dot cat-${categories.indexOf(finding.category)}`}><CategorySymbol category={finding.category} /></span><span className="activity-line"><strong>{finding.researcher?.display_name ?? 'A researcher'} {finding.created_at === finding.updated_at ? 'added a finding' : 'updated a finding'}</strong><small>{finding.title || 'Untitled draft'} · {finding.category}</small></span><span className={`status-pill status-${finding.status.toLowerCase().replaceAll(' ', '-')}`}>{finding.status}</span><time>{timeAgo(finding.updated_at)}</time></button>)}{!findings.length && <div className="empty-state"><h3>No activity yet</h3><p>Team contributions will show up here.</p></div>}</section></div>
}

function timeAgo(value: string) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000))
  if (minutes < 1) return 'just now'
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return `${days}d ago`
  return new Date(value).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

function normalizeDoi(value?: string | null) {
  return value?.trim().toLowerCase().replace(/^https?:\/\/(dx\.)?doi\.org\//, '').replace(/^doi:\s*/, '') ?? ''
}

export default App
