import * as vscode from 'vscode';

export type Role = 'instructor' | 'student';

export function getRole(): Role {
    const envRole = process.env.CLASSROOM_SYNC_ROLE?.toLowerCase();
    return envRole === 'instructor' ? 'instructor' : 'student';
}

function cfg() {
    return vscode.workspace.getConfiguration('classroomSync');
}

export function getPort(): number {
    return cfg().get<number>('port', 3000);
}

export function getToken(): string {
    return cfg().get<string>('token', '');
}

export function getInstructorHost(): string {
    return cfg().get<string>('instructorHost', '');
}

export function getStudentHosts(): string[] {
    return cfg().get<string[]>('studentHosts', []);
}

export function getAlwaysAllowSync(): boolean {
    return cfg().get<boolean>('alwaysAllowSync', false);
}

export async function setAlwaysAllowSync(value: boolean): Promise<void> {
    await cfg().update('alwaysAllowSync', value, vscode.ConfigurationTarget.Workspace);
}

export function getInstructorBaseUrl(): string {
    const host = getInstructorHost();
    const port = getPort();
    return `http://${host}:${port}`;
}

/**
 * Prompts the student for the instructor's connection string and saves it
 * to workspace settings. Accepts either a bare IP or "ip:port?token=xxx".
 */
export async function connectToInstructor(): Promise<void> {
    const input = await vscode.window.showInputBox({
        title: 'Connect to Instructor',
        prompt: 'Paste the instructor connection string  (e.g. 10.0.0.4  or  10.0.0.4:3000?token=abc)',
        ignoreFocusOut: true,
    });

    if (!input) {
        return;
    }

    let host = input.trim();
    let port = 3000;
    let token = '';

    // Parse optional ?token= query param
    const tokenMatch = host.match(/\?token=(.+)$/);
    if (tokenMatch) {
        token = tokenMatch[1];
        host = host.replace(/\?token=.+$/, '');
    }

    // Parse optional :port
    const portMatch = host.match(/:(\d+)$/);
    if (portMatch) {
        port = parseInt(portMatch[1], 10);
        host = host.replace(/:\d+$/, '');
    }

    const config = vscode.workspace.getConfiguration('classroomSync');
    await config.update('instructorHost', host, vscode.ConfigurationTarget.Workspace);
    await config.update('port', port, vscode.ConfigurationTarget.Workspace);
    if (token) {
        await config.update('token', token, vscode.ConfigurationTarget.Workspace);
    }

    const tokenMsg = token ? ' Token saved.' : ' (No token in string — enter it manually in settings if required.)';
    vscode.window.showInformationMessage(
        `Connected to instructor at ${host}:${port}.${tokenMsg}`
    );
}
