import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import * as format from '../src/lib/format.js'

const frontendRoot = new URL('../', import.meta.url)

test('escapeHtml encodes project-controlled tooltip text', () => {
    assert.equal(typeof format.escapeHtml, 'function')
    assert.equal(
        format.escapeHtml(`<img src=x onerror="alert(1)">Tom & 'Jerry'`),
        '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;Tom &amp; &#39;Jerry&#39;',
    )
})

test('ECharts HTML tooltips encode every project-controlled field', async () => {
    const [foreshadowingSource, charactersSource] = await Promise.all([
        readFile(new URL('src/pages/ForeshadowingPage.jsx', frontendRoot), 'utf8'),
        readFile(new URL('src/pages/CharactersPage.jsx', frontendRoot), 'utf8'),
    ])

    assert.match(foreshadowingSource, /escapeHtml\(row\.content\)/)
    assert.match(foreshadowingSource, /escapeHtml\(row\.statusText\)/)
    assert.match(charactersSource, /escapeHtml\(params\.data\?\.name \|\| '关系'\)/)
    assert.match(charactersSource, /escapeHtml\(params\.data\?\.name \|\| '实体'\)/)
    assert.match(charactersSource, /escapeHtml\(params\.data\?\.type \|\| '未知类型'\)/)
})
