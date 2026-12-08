import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { _electron } from 'playwright-core'
import electron from 'electron'

const dir = await mkdtemp(path.join(tmpdir(), 'novelrpg-ui-'))
const errors = []
let desktop
try {
  for (let i = 0; i < 2; i++) {
    desktop = await _electron.launch({
      executablePath: electron,
      args: ['.', '--user-data-dir=' + dir],
    })
    const page = await desktop.firstWindow()
    page.on('pageerror', (error) => errors.push(error.message))
    if (!i) {
      await page.getByRole('button', { name: '开玩前配置' }).click()
      await page
        .getByRole('button', { name: '配置', exact: true })
        .first()
        .click()
      await page.locator('#provider').selectOption('claude')
      await page.locator('#route').selectOption('subscription')
      assert.ok(
        await page.getByRole('button', { name: '登录官方订阅' }).isVisible(),
      )
      await page.locator('#route').selectOption('custom')
      assert.ok(await page.locator('#endpoint').isVisible())
      assert.equal(
        await page.locator('#secret').getAttribute('type'),
        'password',
      )
      await page.locator('#route').selectOption('inherit')
      await page.getByRole('button', { name: '保存配置' }).click()
      await page.getByRole('button', { name: '返回书架', exact: true }).click()
      await page.getByRole('button', { name: '以此开篇' }).click()
      assert.equal(await page.locator('#provider').inputValue(), 'claude')
      assert.equal(await page.locator('#route').inputValue(), 'inherit')
      await page.locator('#provider').selectOption('codex')
      const luna = page.locator('#models option[value="gpt-6-luna"]')
      if (await luna.count()) {
        await page.locator('#models').selectOption('gpt-6-luna')
        await page.locator('#effort').selectOption('low')
      }
      await page.getByRole('button', { name: '开始游玩' }).click()
    }
    await page.getByRole('heading', { name: '候潮室' }).waitFor()
    assert.equal(await page.locator('.choice').count(), 4)
    assert.equal(await page.getByText('备用灯芯', { exact: true }).count(), 1)
    await page.getByRole('button', { name: '都不满意，自行输入' }).click()
    assert.equal(
      await page
        .locator('#intent')
        .evaluate((el) => el === document.activeElement),
      true,
    )
    await page.getByRole('button', { name: '历史实录' }).click()
    await page.getByRole('heading', { name: '游历实录' }).waitFor()
    await page.getByRole('button', { name: 'Agent 设置' }).click()
    await page
      .getByRole('button', { name: '配置', exact: true })
      .first()
      .click()
    await page.locator('#provider').selectOption('claude')
    assert.equal(await page.locator('#models').inputValue(), '')
    assert.equal(await page.locator('#effort').inputValue(), '')
    if (
      await page
        .getByText('使用本机 Claude Code 已配置的账号或供应商。', {
          exact: false,
        })
        .count()
    ) {
      await page.getByRole('button', { name: '保存配置' }).click()
      await page
        .locator('.setting-row')
        .first()
        .getByText(/Claude Code/)
        .waitFor()
    } else {
      await page.getByRole('button', { name: '取消' }).click()
    }
    await desktop.close()
    desktop = null
  }
  assert.deepEqual(errors, [])
  console.log(
    '桌面窗口已验证：建档、角色卡、自由行动、历史、Agent 设置、重启恢复。',
  )
} finally {
  if (desktop) await desktop.close()
  await rm(dir, {
    recursive: true,
    force: true,
    maxRetries: 4,
    retryDelay: 200,
  })
}
