package com.learn;

public class Beeper {
public void beep() {
    String[] listwords = new String[]{"Java ", "Code ", "Geeks ", "is", " the ", "best ", "ever"};

    int[] pause = new int[]{300, 150, 150, 250, 450, 250, 1};

    for (int i = 0; i < pause.length; i++) {

// Ring the bell using AWT

        java.awt.Toolkit.getDefaultToolkit().beep();

        System.out.print(listwords[i]);

//        System.out.flush();

// Wait a while before beeping again.

        try {

            Thread.sleep(pause[i]);

        } catch (InterruptedException e) {

        }
    }
}
    public static void main(String[] args) {
	new Beeper().beep();
    }
}
