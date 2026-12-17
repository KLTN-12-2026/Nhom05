package com.example.demochatbot.service.evaluate;

import java.io.*;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.*;
import java.util.zip.*;

/** The same UTF-16 paragraph/page convention as the native EPUB reader. */
final class EpubCoverageParser {
    record TextBasis(String documentVersion, int total) {}
    private static List<String> matches(String value, String expression) {
        return Pattern.compile(expression).matcher(value).results().map(MatchResult::group).toList();
    }
    private static String group(String value, String expression, String fallback) {
        Matcher matcher = Pattern.compile(expression).matcher(value);
        return matcher.find() ? matcher.group(1) : fallback;
    }
    private static String attribute(String tag, String name) {
        return group(tag, "\\b" + name + "=[\"']([^\"']+)[\"']", "");
    }
    static String plain(String html) {
        String text = html.replaceAll("(?is)<(script|style)\\b[^>]*>.*?</\\1>", "")
            .replaceAll("(?i)</(?:p|h[1-6]|div|li)>|<br\\s*/?\\s*>", "\n")
            .replaceAll("<[^>]+>", "");
        Map<String,String> entities = Map.of("amp","&", "lt","<", "gt",">", "quot","\"", "apos","'", "nbsp"," ");
        text = Pattern.compile("&(amp|lt|gt|quot|apos|nbsp);").matcher(text)
            .replaceAll(m -> Matcher.quoteReplacement(entities.get(m.group(1))));
        return Pattern.compile("&#(x[0-9a-f]+|\\d+);", Pattern.CASE_INSENSITIVE).matcher(text)
            .replaceAll(m -> Matcher.quoteReplacement(new String(Character.toChars(
                m.group(1).toLowerCase().startsWith("x") ? Integer.parseInt(m.group(1).substring(1),16) : Integer.parseInt(m.group(1))))));
    }
    private static int hash(int hash, String text) {
        for (int i=0; i<text.length(); i++) hash = (hash ^ text.charAt(i)) * 16777619;
        return hash * 16777619;
    }
    record SpineItem(String name, String html) {
        String body() { return group(html, "(?is)<body\\b[^>]*>(.*?)</body>", null); }
    }

    static List<SpineItem> readSpine(InputStream input) throws IOException {
        Map<String,String> files = new LinkedHashMap<>();
        int archiveSize = 0;
        try (ZipInputStream zip = new ZipInputStream(input, StandardCharsets.UTF_8)) {
            for (ZipEntry entry; (entry=zip.getNextEntry()) != null;) {
                if (entry.isDirectory()) continue;
                byte[] bytes = zip.readNBytes(10 * 1024 * 1024 + 1);
                archiveSize += bytes.length;
                if (bytes.length > 10 * 1024 * 1024 || archiveSize > 100 * 1024 * 1024) return null;
                files.put(entry.getName(), new String(bytes, StandardCharsets.UTF_8));
            }
        }
        String rootTag = group(files.getOrDefault("META-INF/container.xml",""), "(<rootfile\\b[^>]*>)", "");
        String opfPath = attribute(rootTag,"full-path"), opf = files.get(opfPath);
        if (opf == null) return null;
        String prefix = opfPath.contains("/") ? opfPath.substring(0,opfPath.lastIndexOf('/')+1) : "";
        Map<String,String> manifest = new HashMap<>();
        for (String tag : matches(opf,"<item\\b[^>]*>")) {
            String id=attribute(tag,"id"), href=attribute(tag,"href");
            if (!id.isEmpty() && !href.isEmpty()) manifest.put(id,prefix+URLDecoder.decode(href.split("#",2)[0].replace("+","%2B"),StandardCharsets.UTF_8));
        }
        List<String> refs = matches(group(opf,"(?is)<spine\\b[^>]*>(.*?)</spine>",""),"(?i)<itemref\\b[^>]*>");
        List<String> spine = new ArrayList<>();
        for (String ref : refs) {
            String name=manifest.get(attribute(ref,"idref"));
            if (name == null || spine.contains(name)) return null;
            spine.add(name);
        }
        return spine.stream().map(name -> new SpineItem(name, files.getOrDefault(name, ""))).toList();
    }

    static TextBasis parse(InputStream input) throws IOException {
        List<SpineItem> spine = readSpine(input);
        if (spine == null || spine.isEmpty()) return null;
        int fingerprint=0x811c9dc5, total=0, chapter=0;
        for (SpineItem item : spine) {
            chapter++;
            String name = item.name(), html = item.html(), body = item.body();
            if (body == null || !name.matches("(?i).*\\.(?:x?html?|xht)$") ||
                Pattern.compile("(?i)<(?:[\\w-]+:)?(?:img|image|svg|canvas|object|iframe|video|audio|math|script|embed)\\b").matcher(body).find()) return null;
            List<String> paragraphs=Arrays.stream(plain(body).split("\n")).map(String::strip).filter(s -> !s.isEmpty()).toList();
            if (paragraphs.isEmpty()) return null;
            String title=plain(group(html,"(?is)<h[12]\\b[^>]*>(.*?)</h[12]>","Chương "+chapter)).strip();
            int length=paragraphs.stream().mapToInt(String::length).sum(), pageLength=0;
            fingerprint=hash(fingerprint,title);
            for (String paragraph : paragraphs) {
                if (length>1800 && pageLength>0 && pageLength+paragraph.length()>1500) {
                    fingerprint=hash(fingerprint,title); pageLength=0;
                }
                fingerprint=hash(fingerprint,paragraph); pageLength+=paragraph.length(); total+=paragraph.length();
            }
        }
        return total>0 ? new TextBasis("EPUB-"+Integer.toUnsignedString(fingerprint,16),total) : null;
    }
}
