import { tmpdir } from 'node:os'
import { ASSERT_LOCAL_PATH, runWindowsFileAction, runWindowsFileScript } from './windows-write.ts'

const DELETE_SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$target = $env:APP_WRITE_TARGET
${ASSERT_LOCAL_PATH}
try {
  Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.IO;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using Microsoft.Win32.SafeHandles;
using FILETIME = System.Runtime.InteropServices.ComTypes.FILETIME;

public static class WorkspaceDelete {
    private const uint GenericRead = 0x80000000;
    private const uint DeleteAccess = 0x00010000;
    private const uint OpenExisting = 3;
    private const uint OpenReparsePoint = 0x00200000;
    private const int FileDispositionInfo = 4;
    private const int FileIdInfo = 18;

    [StructLayout(LayoutKind.Sequential)]
    private struct FileInformation {
        public FileAttributes Attributes;
        public FILETIME CreationTime, LastAccessTime, LastWriteTime;
        public uint Volume, SizeHigh, SizeLow, LinkCount, IndexHigh, IndexLow;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct FileIdentity {
        public ulong Volume, IdLow, IdHigh;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern SafeFileHandle CreateFileW(string path, uint access, uint share,
        IntPtr security, uint disposition, uint flags, IntPtr template);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true, SetLastError = true)]
    private static extern uint GetFinalPathNameByHandleW(SafeFileHandle handle, StringBuilder path,
        uint capacity, uint flags);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetFileInformationByHandle(SafeFileHandle handle, out FileInformation info);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool GetFileInformationByHandleEx(SafeFileHandle handle, int infoClass,
        out FileIdentity id, int size);

    [DllImport("kernel32.dll", SetLastError = true)]
    private static extern bool SetFileInformationByHandle(SafeFileHandle handle, int infoClass,
        ref byte deleteFile, uint size);

    public static string Run(string path, int limit, string expectedId, string expectedHash) {
        bool applying = !String.IsNullOrEmpty(expectedId);
        uint access = applying ? GenericRead | DeleteAccess : GenericRead;
        uint share = applying ? (uint)FileShare.None : (uint)FileShare.Read;
        using (var handle = CreateFileW(path, access, share, IntPtr.Zero, OpenExisting,
            OpenReparsePoint, IntPtr.Zero)) {
            if (handle.IsInvalid) {
                int error = Marshal.GetLastWin32Error();
                return error == 2 || error == 3 || (error == 5 && Directory.Exists(path))
                    ? "conflict" : "failed";
            }

            // Resolve on the opened handle so an ancestor swap cannot redirect the operation.
            var resolved = new StringBuilder(path.Length + 5);
            uint length = GetFinalPathNameByHandleW(handle, resolved, (uint)resolved.Capacity, 0);
            if (length == 0) throw new Win32Exception();
            if (length >= resolved.Capacity ||
                !String.Equals(resolved.ToString(), @"\\?\" + path, StringComparison.OrdinalIgnoreCase))
                return "conflict";

            FileInformation info;
            if (!GetFileInformationByHandle(handle, out info)) throw new Win32Exception();
            if (info.LinkCount != 1 ||
                (info.Attributes & (FileAttributes.Directory | FileAttributes.ReparsePoint)) != 0)
                return "conflict";

            FileIdentity id;
            if (!GetFileInformationByHandleEx(handle, FileIdInfo, out id, Marshal.SizeOf(typeof(FileIdentity))))
                throw new Win32Exception();
            string identity = String.Format("{0:X16}{1:X16}{2:X16}", id.Volume, id.IdLow, id.IdHigh);
            if (applying && identity != expectedId) return "conflict";

            using (var file = new FileStream(handle, FileAccess.Read))
            using (var reader = new BinaryReader(file)) {
                byte[] bytes = reader.ReadBytes(limit + 1);
                if (bytes.Length > limit) return "conflict";
                if (!applying) return identity + ":" + Convert.ToBase64String(bytes);

                using (var sha = SHA256.Create()) {
                    string hash = BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "");
                    if (!String.Equals(hash, expectedHash, StringComparison.OrdinalIgnoreCase))
                        return "conflict";
                }
                byte deleteFile = 1;
                if (!SetFileInformationByHandle(handle, FileDispositionInfo, ref deleteFile, 1))
                    return "failed";
            }
        }
        return "applied";
    }
}
'@
  try {
    Assert-LocalPath $target
  } catch [IO.FileNotFoundException], [IO.DirectoryNotFoundException], [IO.InvalidDataException] {
    [Console]::WriteLine('conflict')
    return
  }
  [Console]::WriteLine([WorkspaceDelete]::Run(
    $target, [int]$env:APP_DELETE_LIMIT, $env:APP_DELETE_ID, $env:APP_DELETE_HASH
  ))
} catch {
  [Console]::WriteLine('failed')
}
`

function deletionEnvironment(limit: number) {
  return { TEMP: tmpdir(), APP_DELETE_LIMIT: String(limit) }
}

export async function readWindowsDeleteSnapshot(path: string, limit: number, signal: AbortSignal) {
  const result = await runWindowsFileScript(DELETE_SCRIPT, path, {
    env: deletionEnvironment(limit),
    signal,
  })
  const [, id, content] = /^([0-9A-F]{48}):([A-Za-z0-9+/=]*)$/.exec(result) ?? []
  if (!id || content === undefined) return null
  return { id, bytes: Buffer.from(content, 'base64') }
}

export function deleteWindowsFile(path: string, id: string, hash: string, limit: number) {
  return runWindowsFileAction(DELETE_SCRIPT, path, {
    env: { ...deletionEnvironment(limit), APP_DELETE_ID: id, APP_DELETE_HASH: hash },
  })
}
