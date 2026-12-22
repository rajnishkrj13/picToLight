using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Text;
using System.Threading;

[assembly: AssemblyTitle("Smart Warehouse OS")]
[assembly: AssemblyDescription("Smart Warehouse OS for 64-bit Windows")]
[assembly: AssemblyProduct("Smart Warehouse OS")]

internal static class WindowsLauncher
{
    private const string Footer = "SWOSPKG1";
    private const int FooterSize = 32;

    private static int Main()
    {
        try
        {
            string root = Environment.GetEnvironmentVariable("SWOS_DESKTOP_HOME");
            if (String.IsNullOrEmpty(root))
                root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "SmartWarehouseOS");
            root = Path.GetFullPath(root);
            Directory.CreateDirectory(root);
            // Windows releases the file lock even if the launcher closes unexpectedly.
            using (var instance = new FileStream(Path.Combine(root, "launcher.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None))
            {
                string runtime = Install(root);
                return Run(runtime, Path.Combine(root, "data"));
            }
        }
        catch (Exception failure)
        {
            Console.Error.WriteLine(failure.Message);
            PauseAfterError();
            return 1;
        }
    }

    private static string Install(string root)
    {
        string executable = Assembly.GetExecutingAssembly().Location;
        using (var source = File.OpenRead(executable))
        using (var reader = new BinaryReader(source))
        {
            source.Seek(-FooterSize, SeekOrigin.End);
            long size = reader.ReadInt64();
            var package = new Guid(reader.ReadBytes(16));
            if (size <= 0 || size > source.Length - FooterSize
                || Encoding.ASCII.GetString(reader.ReadBytes(8)) != Footer)
                throw new InvalidDataException("This Smart Warehouse OS executable has an incomplete package.");

            string versions = Path.Combine(root, "versions");
            string target = Path.Combine(versions, package.ToString("N"));
            if (Directory.Exists(target))
                return target;

            Console.WriteLine("Installing Smart Warehouse OS for this Windows user...");
            string staging = Path.Combine(root, "install-" + Guid.NewGuid().ToString("N").Substring(0, 8));
            Directory.CreateDirectory(staging);
            string zip = Path.Combine(staging, "payload.zip");
            string content = Path.Combine(staging, "files");
            try
            {
                source.Seek(-FooterSize - size, SeekOrigin.End);
                using (var output = File.Create(zip))
                {
                    byte[] buffer = new byte[65536];
                    while (size > 0)
                    {
                        int length = source.Read(buffer, 0, (int)Math.Min(size, buffer.Length));
                        if (length == 0) throw new EndOfStreamException();
                        output.Write(buffer, 0, length);
                        size -= length;
                    }
                }
                ZipFile.ExtractToDirectory(zip, content);
                Directory.CreateDirectory(versions);
                Directory.Move(content, target);
            }
            finally
            {
                if (Path.GetDirectoryName(Path.GetFullPath(staging)) == Path.GetFullPath(root).TrimEnd(Path.DirectorySeparatorChar))
                    Directory.Delete(staging, true);
            }
            return target;
        }
    }

    private static int Run(string runtime, string data)
    {
        var start = new ProcessStartInfo
        {
            FileName = Path.Combine(runtime, "runtime", "node.exe"),
            Arguments = "scripts/desktop-run.cjs \"" + data + "\"",
            WorkingDirectory = runtime,
            UseShellExecute = false,
            CreateNoWindow = true,
            RedirectStandardInput = true,
            RedirectStandardOutput = true,
            RedirectStandardError = true
        };
        // The embedded Prisma engine and PostgreSQL load the bundled VC runtime.
        start.EnvironmentVariables["PATH"] = Path.Combine(runtime, "runtime") + ";" + start.EnvironmentVariables["PATH"];
        using (var worker = new Process { StartInfo = start })
        {
            worker.OutputDataReceived += delegate(object sender, DataReceivedEventArgs output)
            {
                if (output.Data == null) return;
                Console.WriteLine(output.Data);
                if (!output.Data.StartsWith("READY http://127.0.0.1:", StringComparison.Ordinal)) return;
                string url = output.Data.Substring(6);
                Console.WriteLine("Open " + url + " in your browser. Press Enter here to stop.");
                if (Environment.GetEnvironmentVariable("SWOS_DESKTOP_NO_BROWSER") != "1")
                {
                    try { Process.Start(new ProcessStartInfo(url) { UseShellExecute = true }); }
                    catch { Console.WriteLine("Open the address above in your browser."); }
                }
            };
            worker.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs output)
            {
                if (output.Data != null) Console.Error.WriteLine(output.Data);
            };
            worker.Start();
            worker.BeginOutputReadLine();
            worker.BeginErrorReadLine();
            int stopping = 0;
            Action stop = delegate
            {
                if (Interlocked.Exchange(ref stopping, 1) == 0)
                    worker.StandardInput.Close();
            };
            ConsoleCancelEventHandler cancel = delegate(object sender, ConsoleCancelEventArgs args)
            {
                args.Cancel = true;
                stop();
            };
            Console.CancelKeyPress += cancel;
            try
            {
                new Thread(() => { Console.ReadLine(); stop(); }) { IsBackground = true }.Start();
                worker.WaitForExit();
                if (worker.ExitCode != 0) PauseAfterError();
                return worker.ExitCode;
            }
            finally { Console.CancelKeyPress -= cancel; }
        }
    }

    private static void PauseAfterError()
    {
        if (!Console.IsInputRedirected)
        {
            Console.WriteLine("Press a key to close.");
            try { Console.ReadKey(true); }
            catch (InvalidOperationException) { }
        }
    }
}
