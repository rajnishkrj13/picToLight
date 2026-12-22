using System;
using System.IO;
using System.IO.Compression;

internal static class WindowsArchive
{
    private static void Main(string[] args)
    {
        using (var file = File.Create(args[1]))
        using (var zip = new ZipArchive(file, ZipArchiveMode.Create))
        {
            foreach (string line in File.ReadLines(args[0]))
            {
                string[] fields = line.Split('\t');
                zip.CreateEntryFromFile(fields[0], fields[1], CompressionLevel.Fastest);
            }
        }
    }
}
