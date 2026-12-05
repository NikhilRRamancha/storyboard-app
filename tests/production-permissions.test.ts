import assert from 'node:assert/strict'
import test from 'node:test'
import { permissionsForRole, permissionsForRoles } from '../shared/production-permissions'
test('writer and wardrobe presets grant views and their own editing rights', () => {
  const writer = permissionsForRole('script-writer')
  assert.equal(writer.viewScript, true)
  assert.equal(writer.editScript, true)
  assert.equal(writer.viewWardrobe, true)

  const wardrobe = permissionsForRole('wardrobe')
  assert.equal(wardrobe.viewWardrobe, true)
  assert.equal(wardrobe.editWardrobe, true)
  assert.equal(wardrobe.viewScript, true)
  assert.equal(wardrobe.viewCharacters, true)
})

test('production role permission results do not share mutable state', () => {
  const director = permissionsForRole('director')
  director.viewScript = false
  assert.equal(permissionsForRole('director').viewScript, true)
})

test('multiple project roles combine editing permissions independently of legacy view flags', () => {
  const permissions = permissionsForRoles([permissionsForRole('script-writer'), permissionsForRole('wardrobe')])
  assert.equal(permissions.editScript, true)
  assert.equal(permissions.editWardrobe, true)
  const hidden = permissionsForRoles([{ ...permissionsForRole('wardrobe'), viewWardrobe: false }])
  assert.equal(hidden.editWardrobe, true)
  assert.equal(permissionsForRoles([]).viewWardrobe, false)
})

test('call-sheet editing is separately granted and combines across roles', () => {
  assert.equal(permissionsForRole('viewer').editCallSheet, false)
  assert.equal(permissionsForRole('project-admin').editCallSheet, true)
  assert.equal(permissionsForRoles([{ ...permissionsForRole('viewer'), editCallSheet: true }, permissionsForRole('wardrobe')]).editCallSheet, true)
})
