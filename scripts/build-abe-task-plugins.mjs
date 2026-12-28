import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// 复用现有 Harness 的 SDK 和构建依赖，仅写本项目插件产物，不安装或下载依赖。
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const harnessArg = process.argv[2] || process.env.ABE_HARNESS_DIR
if (!harnessArg) throw new Error('请提供现有 Harness 目录：node scripts/build-abe-task-plugins.mjs <Harness目录>')
const harness = path.resolve(harnessArg)
const packages = path.join(harness, 'node_modules', '.pnpm')
const sdk = path.join(harness, 'packages', 'core', 'tools', 'lib', 'index.js')
if (!existsSync(packages) || !existsSync(sdk)) throw new Error('Harness SDK 或本地依赖尚未准备，请检查提供的目录；本脚本不自动安装依赖。')
const versions = readdirSync(packages).filter(name => /^esbuild@\d/.test(name))
  .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
const esbuildPath = versions.map(name => path.join(packages, name, 'node_modules', 'esbuild', 'lib', 'main.js')).find(existsSync)
if (!esbuildPath) throw new Error('现有 Harness 依赖中没有 esbuild，请先准备该工程的构建环境。')
const require = createRequire(import.meta.url)
const esbuild = require(esbuildPath)
for (const plugin of ['abe-codegen', 'harness-plugin-abe-workbench']) {
  const bundled = plugin === 'abe-codegen'
  const outfile = path.join(repo, 'harness-plugin', plugin, 'lib', 'index.js')
  const result = await esbuild.build({
    absWorkingDir: harness,
    entryPoints: [path.join(repo, 'harness-plugin', plugin, 'src', 'index.ts')],
    outfile, write: false,
    bundle: bundled, format: 'esm', platform: 'node', target: 'es2022', charset: 'utf8',
    tsconfig: path.join(harness, 'tsconfig.json'),
    ...(bundled ? { alias: { '@deepseek-ai/dsh-tools': sdk } } : {}),
  })
  const contents = result.outputFiles[0].contents
  // 不重复覆写相同产物；变更先写临时文件再替换，避免 Windows 映射占用导致截断失败。
  if (!existsSync(outfile) || !readFileSync(outfile).equals(Buffer.from(contents))) {
    mkdirSync(path.dirname(outfile), { recursive: true })
    const temporary = `${outfile}.building-${process.pid}`
    try {
      writeFileSync(temporary, contents, { flag: 'wx' })
      renameSync(temporary, outfile)
    } finally { if (existsSync(temporary)) unlinkSync(temporary) }
  }
  process.stdout.write(`Built ${plugin}\n`)
}
