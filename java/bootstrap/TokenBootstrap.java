package com.xldf.launcher;

import java.io.InputStreamReader;
import java.lang.reflect.InvocationTargetException;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public final class TokenBootstrap {
    private static final String TOKEN_MARKER = "XLDF_TOKEN_FROM_STDIN";

    public static void main(String[] args) throws Throwable {
        if (args.length < 2 || !args[0].matches("[A-Za-z_$][A-Za-z0-9_$.]*")) {
            throw new IllegalArgumentException("Invalid Minecraft entry point.");
        }

        String[] gameArgs = Arrays.copyOfRange(args, 1, args.length);
        int index = -1;
        for (int i = 1; i < gameArgs.length; i++) {
            if ("--accessToken".equals(gameArgs[i - 1]) && TOKEN_MARKER.equals(gameArgs[i])) {
                if (index >= 0) throw new IllegalArgumentException("Duplicate Minecraft token argument.");
                index = i;
            }
        }
        if (index < 0) throw new IllegalArgumentException("Missing Minecraft token argument.");

        InputStreamReader reader = new InputStreamReader(System.in, StandardCharsets.UTF_8);
        StringBuilder token = new StringBuilder();
        for (int value = reader.read(); value != '\n' && value != -1; value = reader.read()) {
            if (value < 33 || value > 126 || token.length() >= 32768) {
                throw new IllegalArgumentException("Invalid token received.");
            }
            token.append((char) value);
        }
        if (token.length() == 0) throw new IllegalArgumentException("No Minecraft token received.");
        gameArgs[index] = token.toString();

        try {
            Class.forName(args[0]).getMethod("main", String[].class).invoke(null, (Object) gameArgs);
        } catch (InvocationTargetException e) {
            throw e.getCause();
        }
    }
}
