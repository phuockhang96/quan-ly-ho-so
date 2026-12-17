import { describe, expect, it } from 'vitest'
import {
  assertEmbeddedWorkspaceId,
  assertZaloExtensionTool,
  isAllowedWorkspaceUrl,
  normalizeWorkspaceBounds,
  normalizeWorkspaceTargetUrl,
  shouldOpenAsPopup
} from './workspacePolicy'

describe('workspacePolicy', () => {
  describe('assertEmbeddedWorkspaceId', () => {
    it('accepts supported workspace IDs', () => {
      expect(assertEmbeddedWorkspaceId('zalo')).toBe('zalo')
      expect(assertEmbeddedWorkspaceId('facebook')).toBe('facebook')
      expect(assertEmbeddedWorkspaceId('masothue')).toBe('masothue')
    })

    it('rejects unknown or prototype-chain keys', () => {
      expect(() => assertEmbeddedWorkspaceId('google')).toThrow('Workspace không hợp lệ.')
      expect(() => assertEmbeddedWorkspaceId('toString')).toThrow('Workspace không hợp lệ.')
      expect(() => assertEmbeddedWorkspaceId('__proto__')).toThrow('Workspace không hợp lệ.')
      expect(() => assertEmbeddedWorkspaceId(null)).toThrow('Workspace không hợp lệ.')
    })
  })

  describe('assertZaloExtensionTool', () => {
    it('accepts valid ZChat extension tools and rejects others', () => {
      expect(assertZaloExtensionTool('dashboard')).toBe('dashboard')
      expect(assertZaloExtensionTool('settings')).toBe('settings')
      expect(assertZaloExtensionTool('analytics')).toBe('analytics')
      expect(() => assertZaloExtensionTool('unknown')).toThrow()
    })
  })

  describe('normalizeWorkspaceBounds', () => {
    it('rounds and clamps finite bounds to non-negative integers', () => {
      expect(
        normalizeWorkspaceBounds({ x: -5.2, y: 12.6, width: 800.4, height: 600.8 })
      ).toEqual({ x: 0, y: 13, width: 800, height: 601 })
    })

    it('throws on NaN, Infinity, or malformed objects', () => {
      expect(() => normalizeWorkspaceBounds(null)).toThrow()
      expect(() =>
        normalizeWorkspaceBounds({ x: Number.NaN, y: 0, width: 100, height: 100 })
      ).toThrow()
      expect(() =>
        normalizeWorkspaceBounds({ x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 100 })
      ).toThrow()
    })
  })

  describe('isAllowedWorkspaceUrl', () => {
    it('isolates each workspace to its own domains', () => {
      expect(isAllowedWorkspaceUrl('zalo', 'https://chat.zalo.me')).toBe(true)
      expect(isAllowedWorkspaceUrl('zalo', 'https://id.zalo.me/account')).toBe(true)
      expect(isAllowedWorkspaceUrl('zalo', 'https://www.facebook.com')).toBe(false)

      expect(isAllowedWorkspaceUrl('facebook', 'https://www.facebook.com/groups/123')).toBe(true)
      expect(isAllowedWorkspaceUrl('facebook', 'https://www.messenger.com/t/123')).toBe(true)
      expect(isAllowedWorkspaceUrl('facebook', 'https://masothue.com')).toBe(false)

      expect(isAllowedWorkspaceUrl('masothue', 'https://masothue.com/0100109106')).toBe(true)
      expect(isAllowedWorkspaceUrl('masothue', 'https://www.masothue.com')).toBe(true)
      expect(isAllowedWorkspaceUrl('masothue', 'https://chat.zalo.me')).toBe(false)
    })

    it('restricts chrome-extension protocol to Zalo and matching extension ID', () => {
      expect(
        isAllowedWorkspaceUrl('zalo', 'chrome-extension://ext123/page/popup.html', {
          loadedExtensionId: 'ext123'
        })
      ).toBe(true)
      expect(
        isAllowedWorkspaceUrl('zalo', 'chrome-extension://other999/page/popup.html', {
          loadedExtensionId: 'ext123'
        })
      ).toBe(false)
      expect(
        isAllowedWorkspaceUrl('facebook', 'chrome-extension://ext123/page/popup.html')
      ).toBe(false)
    })

    it('rejects non-HTTPS schemes and embedded credentials', () => {
      expect(isAllowedWorkspaceUrl('masothue', 'http://masothue.com')).toBe(false)
      expect(isAllowedWorkspaceUrl('facebook', 'javascript:alert(1)')).toBe(false)
      expect(isAllowedWorkspaceUrl('facebook', 'https://user:pass@www.facebook.com')).toBe(false)
    })

    it('only allows Google OAuth hosts on Zalo when allowAuthHosts is enabled', () => {
      expect(isAllowedWorkspaceUrl('zalo', 'https://accounts.google.com/o/oauth2/v2/auth')).toBe(
        false
      )
      expect(
        isAllowedWorkspaceUrl('zalo', 'https://accounts.google.com/o/oauth2/v2/auth', {
          allowAuthHosts: true
        })
      ).toBe(true)
      expect(
        isAllowedWorkspaceUrl('masothue', 'https://accounts.google.com/o/oauth2/v2/auth', {
          allowAuthHosts: true
        })
      ).toBe(false)
    })
  })

  describe('normalizeWorkspaceTargetUrl', () => {
    it('prepends https:// and validates domain ownership', () => {
      expect(normalizeWorkspaceTargetUrl('masothue', 'masothue.com/tra-cuu')).toBe(
        'https://masothue.com/tra-cuu'
      )
      expect(normalizeWorkspaceTargetUrl('facebook', '  https://fb.com/example  ')).toBe(
        'https://fb.com/example'
      )
    })

    it('rejects cross-workspace URLs with a clear tab-specific message', () => {
      expect(() => normalizeWorkspaceTargetUrl('masothue', 'https://www.facebook.com')).toThrow(
        'Tab Mã số thuế chỉ hỗ trợ các trang thuộc Mã số thuế.'
      )
      expect(() => normalizeWorkspaceTargetUrl('zalo', 'http://chat.zalo.me')).toThrow(
        'Địa chỉ workspace phải là một website HTTPS hợp lệ.'
      )
    })
  })

  describe('shouldOpenAsPopup', () => {
    it('allows auth popups and explicit popup windows for allowed hosts', () => {
      expect(shouldOpenAsPopup('zalo', 'https://id.zalo.me/account/login')).toBe(true)
      expect(
        shouldOpenAsPopup('zalo', 'https://accounts.google.com/o/oauth2/v2/auth', 'popup=yes')
      ).toBe(true)
      expect(
        shouldOpenAsPopup('facebook', 'https://www.facebook.com/v19.0/dialog/oauth')
      ).toBe(true)
      expect(
        shouldOpenAsPopup('facebook', 'https://www.facebook.com/sharer.php', 'width=500,height=600')
      ).toBe(true)
    })

    it('keeps regular in-domain links in-tab and blocks disallowed popup hosts', () => {
      expect(shouldOpenAsPopup('facebook', 'https://www.facebook.com/groups/123')).toBe(false)
      expect(shouldOpenAsPopup('masothue', 'https://masothue.com/0100109106')).toBe(false)
      expect(
        shouldOpenAsPopup('masothue', 'https://evil.example/login', 'width=500,height=600')
      ).toBe(false)
    })
  })
})
