// 目录路径比较：统一分隔符与末尾斜杠，Windows 盘符路径不区分大小写

export function samePath(a: string, b: string): boolean {
    const normalize = (path: string): string => {
        const unified = path.replace(/\\/g, '/').replace(/\/+$/u, '')
        return /^[a-zA-Z]:/u.test(unified) ? unified.toLowerCase() : unified
    }

    return normalize(a) === normalize(b)
}
