// 只读预览地址与预览钥：每进程一份随机密钥，工件页因此不必依赖 Dsh 的 cookie 鉴权

import {createHmac, randomBytes, timingSafeEqual} from 'node:crypto'
import {ARTIFACT_CATEGORY_BY_KIND, type ArtifactKind} from '../shared/artifacts.ts'
import {DVS_SERVER_ROUTE_PREFIX} from '../shared/constants.ts'
import {recordWorkspaceHashIdByGeneratingItFromItsCwd} from '../the-so-called-backend/workspace-hash-id-related.ts'
import {generateWorkspaceHashIdOf} from '../util/identifiers.ts'

export class PreviewKeyring {
    private readonly secret = randomBytes(32) // 每个进程一份，重启即换

    // 只读预览 URL 带本进程签发的凭证
    artifactUrl(cwd: string, kind: ArtifactKind, artifactId: string): string {
        const workspaceId = this.remember(cwd)

        return `${DVS_SERVER_ROUTE_PREFIX}/${workspaceId}/${ARTIFACT_CATEGORY_BY_KIND[kind]}/${artifactId}/index.html?k=${this.keyOf(workspaceId, kind, artifactId)}`
    }

    // Run 页面以不可猜的 runId 本身作为凭证
    runUrl(cwd: string, kind: ArtifactKind, artifactId: string, runId: string): string {
        return `${DVS_SERVER_ROUTE_PREFIX}/${this.remember(cwd)}/${ARTIFACT_CATEGORY_BY_KIND[kind]}/${artifactId}/runs/${runId}/index.html`
    }

    keyOf(workspaceId: string, kind: ArtifactKind, artifactId: string): string {
        return createHmac('sha256', this.secret).update(`${workspaceId}/${kind}/${artifactId}`).digest('hex').slice(0, 32)
    }

    verify(workspaceId: string, kind: ArtifactKind, artifactId: string, key: string): boolean {
        const expected = Buffer.from(this.keyOf(workspaceId, kind, artifactId))
        const actual = Buffer.from(key)

        return actual.length === expected.length && timingSafeEqual(actual, expected)
    }

    // 后端按 workspaceId 反查 cwd，因此每次签发都要把这对映射记下来
    private remember(cwd: string): string {
        recordWorkspaceHashIdByGeneratingItFromItsCwd(cwd)

        return generateWorkspaceHashIdOf(cwd)
    }
}
